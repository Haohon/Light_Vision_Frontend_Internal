async function test() {
  const url = 'http://localhost:3000/api/analytics/historical-issue-trend?date=2026-08-06';
  try {
    const res = await fetch(url);
    console.log(res.status, await res.text());
  } catch (e) { console.error(e); }
}
test();
