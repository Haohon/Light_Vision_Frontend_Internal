import http from 'http';

http.get('http://127.0.0.1:8181/api/analytics/night-operation-summary', (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    try {
      const parsed = JSON.parse(data);
      console.log(JSON.stringify(parsed.summary, null, 2));
    } catch (e) {
      console.log('Error parsing JSON:', e.message);
    }
  });
}).on('error', err => console.error(err.message));
