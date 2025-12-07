const http = require('http');

const PROXY_PORT = 8080;

const requestHandler = (clientReq, clientRes) => {
    const fullUrl = clientReq.url;
    const url = new URL(fullUrl);
    clientRes.end('Connected to Proxy');
    console.log(`[HTTP] Proxying: ${clientReq.method} ${fullUrl}`);
}

http.createServer(requestHandler).listen(PROXY_PORT, (error) => {
    console.log(error || `Proxy server running on port ${PROXY_PORT}`);
});