// Follow the same controls as the user, including secondary pages on smartphones.
export async function goTo(page, label) {
  const nav = page.locator('.bottom-nav')
  await page.locator('.cinema-nav').waitFor({state:'attached'})
  if (label === 'Settings' || label === 'Paramètres') {
    if (!await page.locator('.nav-profile').isVisible())
      await page.locator('.detail-toolbar button:visible, .nav-back:visible').first().click()
    await page.locator('.nav-profile').click()
    await page.locator('.profile-menu [data-destination=settings]').click()
    return
  }
  for (let n = 0; n < 8 && !await nav.isVisible(); n++) {
    await page.locator('.detail-toolbar button:visible, .back-button:visible').first().click()
  }
  await nav.getByRole('button', { name: label, exact: true }).click()
}
export async function detailsMenu(page) {
  await page.locator('.detail-more:visible, .mobile-more:visible').first().click()
}
