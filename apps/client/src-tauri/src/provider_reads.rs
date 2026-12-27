//! Cancellation is addressed by an opaque id, never a provider URL. Synchronous
//! IPC can arrive before Tauri schedules the corresponding async fetch.
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;

#[derive(Default)]
struct Registry {
    active: HashMap<String, Option<oneshot::Sender<()>>>,
    early: HashMap<String, Instant>,
}

static REQUESTS: LazyLock<Mutex<Registry>> = LazyLock::new(Default::default);

impl Registry {
    fn prune(&mut self) {
        self.early
            .retain(|_, time| time.elapsed() < Duration::from_secs(10));
    }
    fn begin(&mut self, id: &str) -> Result<oneshot::Receiver<()>, String> {
        self.prune();
        if self.early.remove(id).is_some() {
            return Err("Cancelled".into());
        }
        if id.len() > 64 || id.is_empty() || self.active.len() >= 64 || self.active.contains_key(id)
        {
            return Err("Invalid read".into());
        }
        let (sender, receiver) = oneshot::channel();
        self.active.insert(id.to_owned(), Some(sender));
        Ok(receiver)
    }
    fn cancel(&mut self, id: String) {
        if let Some(sender) = self.active.get_mut(&id) {
            if let Some(sender) = sender.take() {
                let _ = sender.send(());
            }
        } else {
            self.prune();
            if !id.is_empty() && id.len() <= 64 && self.early.len() < 128 {
                self.early.insert(id, Instant::now());
            }
        }
    }
}

struct ReadGuard(String);

impl Drop for ReadGuard {
    fn drop(&mut self) {
        if let Ok(mut requests) = REQUESTS.lock() {
            requests.active.remove(&self.0);
        }
    }
}

pub fn cancel(id: String) {
    if let Ok(mut requests) = REQUESTS.lock() {
        requests.cancel(id);
    }
}

pub async fn run<T>(
    id: String,
    work: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    let stopped = REQUESTS.lock().map_err(|_| "Provider busy")?.begin(&id)?;
    let _guard = ReadGuard(id);
    tokio::select! {
        biased;
        _ = stopped => Err("Cancelled".into()),
        reply = work => reply,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cancellation_covers_both_arrival_orders_and_isolated_ids() {
        let mut book = Registry::default();
        book.cancel("early".into());
        assert_eq!(book.begin("early").unwrap_err(), "Cancelled");
        let mut a = book.begin("one").unwrap();
        let mut b = book.begin("two").unwrap();
        assert!(book.begin("one").is_err());
        book.cancel("one".into());
        book.cancel("one".into());
        assert!(a.try_recv().is_ok());
        assert_eq!(b.try_recv(), Err(oneshot::error::TryRecvError::Empty));
        for n in 0..500 {
            book.cancel(format!("late-{n}"))
        }
        assert_eq!(book.early.len(), 128);
        assert!(book.begin("other").is_ok());
    }
    #[tokio::test]
    async fn early_cancel_discards_unstarted_work_and_completion_releases_slot() {
        cancel("never-start".into());
        let reply: Result<(), String> = run("never-start".into(), async {
            panic!("cancelled job should not execute")
        })
        .await;
        assert_eq!(reply.unwrap_err(), "Cancelled");
        for n in 1..=90 {
            assert_eq!(run("reclaimed".into(), async { Ok(n) }).await, Ok(n));
        }
    }
}
