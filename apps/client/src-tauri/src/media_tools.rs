//! Per-file metadata only. Never send dialogue, filenames or timing samples to a service.
use serde_json::{json, Value};

pub(crate) fn chapters(rows: &[Value], duration: f64, options: &Value) -> Vec<Value> {
    if duration <= 0. || !duration.is_finite() {
        return vec![];
    }
    let mut found = Vec::new();
    for (i, c) in rows.iter().enumerate().take(256) {
        let Some(start) = c["time"].as_f64() else {
            continue;
        };
        let end = rows
            .get(i + 1)
            .map(|v| v["time"].as_f64().unwrap_or(-1.))
            .unwrap_or(duration);
        if start < 0. || end > duration || !(4.0..=240.0).contains(&(end - start)) {
            continue;
        }
        let title = c["title"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_lowercase();
        let name = title
            .trim_end_matches(|c: char| c.is_ascii_digit())
            .trim_end();
        let kind = match name {
            "intro"
            | "op"
            | "opening"
            | "opening credits"
            | "opening theme"
            | "générique"
            | "générique de début"
            | "オープニング"
                if options["chapterIntros"] == true =>
            {
                "intro"
            }
            "previously"
            | "recap"
            | "résumé"
            | "récapitulatif"
            | "précédemment"
            | "前回のあらすじ"
                if options["chapterRecaps"] == true =>
            {
                "recap"
            }
            // Do not advance to the next episode over a post-credit scene.
            "ed" | "outro" | "ending" | "ending theme" | "credits" | "end credits"
            | "générique de fin" | "エンディング"
                if options["chapterIntros"] == true
                    && end >= duration - 0.1
                    && start >= duration * 0.65 =>
            {
                "outro"
            }
            _ => continue,
        };
        if !found.iter().any(|v: &Value| v["kind"] == kind) {
            found.push(json!({"kind":kind,"start":start,"end":end}));
        }
    }
    found
}

// Match cue onsets across languages. Require a clear, repeated offset rather than
// assuming the first subtitle is dialogue (credits and signs are common).
#[derive(Default)]
pub(crate) struct Alignment {
    pair: (i64, i64),
    primary: Vec<i32>,
    reference: Vec<i32>,
    locked: bool,
    applied: Option<f64>,
}

#[derive(Default, Debug)]
pub(crate) struct Change {
    pub reference: Option<i64>,
    pub delay: Option<f64>,
}

impl Alignment {
    pub fn select(&mut self, sid: i64, tracks: &[Value]) -> Change {
        let main = tracks
            .iter()
            .find(|t| t["type"] == "sub" && t["id"] == sid && t["external"] == true);
        let reference = main
            .and_then(|m| {
                tracks
                    .iter()
                    .filter(|t| {
                        t["type"] == "sub"
                            && t["external"] != true
                            && t["forced"] != true
                            && t["id"] != sid
                            && matches!(
                                t["codec"].as_str(),
                                Some(
                                    "ass"
                                        | "ssa"
                                        | "subrip"
                                        | "srt"
                                        | "webvtt"
                                        | "mov_text"
                                        | "text"
                                )
                            )
                    })
                    .max_by_key(|t| t["lang"] == m["lang"])
            })
            .and_then(|t| t["id"].as_i64())
            .unwrap_or(0);
        if self.pair == (sid, reference) {
            return Change::default();
        }
        let changed = self.pair.0 != sid;
        let reset = self.applied.is_some();
        let set = reference > 0 || self.pair.1 > 0;
        *self = Self {
            pair: (sid, reference),
            locked: self.locked && !changed,
            ..Self::default()
        };
        Change {
            reference: set.then_some(reference),
            delay: reset.then_some(0.),
        }
    }
    pub fn manual(&mut self) {
        self.locked = true;
        self.applied = None;
    }
    pub fn sample(&mut self, primary: Option<f64>, reference: Option<f64>) -> Option<f64> {
        if self.locked || self.pair.1 == 0 {
            return None;
        }
        let mut added = false;
        for (samples, time) in [
            (&mut self.primary, primary),
            (&mut self.reference, reference),
        ] {
            if let Some(t) = time.filter(|t| (0.0..864000.0).contains(t)) {
                let ms = (t * 1000.).round() as i32;
                if !samples.contains(&ms) {
                    if samples.len() >= 32 {
                        samples.remove(0);
                    }
                    samples.push(ms);
                    added = true;
                }
            }
        }
        let n = self.primary.len().min(self.reference.len());
        if !added || n < 6 {
            return None;
        }
        let mut votes = std::collections::BTreeMap::<i32, Vec<i32>>::new();
        for x in &self.primary {
            for y in &self.reference {
                let d = y - x;
                if d.abs() <= 12000 {
                    for shift in [0, 140] {
                        votes
                            .entry((d + shift).div_euclid(280) * 280 - shift)
                            .or_default()
                            .push(d);
                    }
                }
            }
        }
        let (&winner, ds) = votes.iter().max_by_key(|(_, v)| v.len())?;
        if ds.len() < 5
            || ds.len() * 3 < n * 2
            || votes
                .iter()
                .any(|(bin, v)| (bin - winner).abs() > 420 && v.len() + 1 >= ds.len())
        {
            return None;
        }
        let mut ds = ds.clone();
        ds.sort_unstable();
        let offset = ds[ds.len() / 2] as f64 / 1000.;
        self.locked = true;
        if offset.abs() < 0.18 {
            return None;
        }
        self.applied = Some(offset);
        Some(offset)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn active() -> Alignment {
        let mut a = Alignment::default();
        let c = a.select(
            2,
            &[
                json!({"type":"sub","id":2,"external":true}),
                json!({"type":"sub","id":1,"codec":"ass"}),
            ],
        );
        assert_eq!(c.reference, Some(1));
        a
    }
    #[test]
    fn ignores_ambiguous_offsets_and_manual_choice() {
        for mut a in [active(), Alignment::default()] {
            for i in 0..15 {
                let t = i as f64;
                assert!(a.sample(Some(t + 1.), Some(t)).is_none())
            }
            a.manual();
            for i in 0..45 {
                let t = (i * i) as f64;
                assert!(a.sample(Some(t + 1.), Some(t)).is_none())
            }
        }
    }
    #[test]
    fn aligns_both_directions_and_resets_on_track_switch() {
        for d in [-2.4, 1.3] {
            let mut a = active();
            let offsets: Vec<_> = [4., 5.4, 8.5, 10., 12.7, 14.4, 16.9, 19.5]
                .into_iter()
                .filter_map(|t| a.sample(Some(t - d), Some(t)))
                .collect();
            assert_eq!(offsets, vec![d]);
            assert_eq!(a.select(1, &[]).delay, Some(0.));
        }
    }
    #[test]
    fn chapters_respect_preferences_and_post_credits() {
        let rows = json!([{"title":"Recap","time":0},{"title":"OP 2","time":12},{"title":"Intro scene","time":102},{"title":"ED","time":1000},{"title":"Extra","time":1090}]);
        let rows = rows.as_array().unwrap();
        let o = json!({"chapterIntros":true,"chapterRecaps":true});
        assert_eq!(chapters(rows, 1100., &o).len(), 2);
        assert_eq!(chapters(&rows[..4], 1090., &o)[2]["kind"], "outro");
        assert!(chapters(rows, 1100., &Value::Null).is_empty());
    }
}

// mpv reports the inclusive content rectangle. Leave a two-pixel guard on each side.
#[cfg(any(test, target_os = "android"))]
pub(crate) fn scope_rect(w: i64, h: i64, x: i64, y: i64, cw: i64, ch: i64) -> Option<String> {
    if !(480..=16384).contains(&w)
        || !(270..=16384).contains(&h)
        || !(0..=2).contains(&x)
        || !(w - 4..=w).contains(&cw)
        || !(0..=h).contains(&y)
        || !(0..=h).contains(&ch)
        || y * 100 < h * 3
        || ch * 100 < h * 48
        || (h - ch - 2 * y).abs() > 4
    {
        return None;
    }
    let top = (y.min(h - y - ch) - 2) / 2 * 2;
    (top > 0).then(|| format!("{}x{}+0+{}", w, h - top * 2, top))
}
#[test]
fn crop_only_centred_letterbox() {
    assert_eq!(
        scope_rect(1280, 720, 0, 92, 1280, 536).as_deref(),
        Some("1280x540+0+90")
    );
    assert!(scope_rect(1280, 720, 0, 0, 1280, 720).is_none());
    assert!(scope_rect(1280, 720, 50, 92, 1180, 536).is_none());
    assert!(scope_rect(1280, 720, 0, 30, 1280, 536).is_none());
    assert!(scope_rect(1280, 720, 0, 320, 1280, 80).is_none());
}
