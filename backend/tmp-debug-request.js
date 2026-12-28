const http = require('http');

const data = JSON.stringify({ status: 'spam', potential: false });
const options = {
  hostname: 'localhost',
  port: 5001,
  path: '/api/leads/31ebdc65-cc3f-4fab-8119-00f0c0041bcd',
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(data),
    'Authorization': `Bearer ${process.env.TOKEN || ''}`
  }
};

const req = http.request(options, (res) => {
  let body = '';
  res.on('data', (chunk) => { body += chunk; });
  res.on('end', () => {
    console.log('statusCode', res.statusCode);
    console.log('headers', res.headers);
    console.log('body', body);
  });
});

req.on('error', (err) => { console.error('request error', err); });
req.write(data);
req.end();
