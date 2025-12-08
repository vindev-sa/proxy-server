const http = require('http');
const net = require('net');

const PROXY_PORT = 8080; 

// Add a simple blocklist (hostnames). Matches exact host or any subdomain.
const BLOCKED_HOSTS = new Set([
    'www.googleadservices.com', 'ad.doubleclick.net', 'ad.vidverto.io' // change to the site you want to block
]);

const isBlockedHost = (host) => {
    if (!host) return false;
    host = host.toLowerCase();
    if (BLOCKED_HOSTS.has(host)) return true;
    for (const b of BLOCKED_HOSTS) {
        // if (host.match("/(ads.|ad.|ads|ad|www.googleadservices.com)/gi")) return true;
        if (!!host.match("/(ads.|ad.|ads|ad)/gi")) return true;
        if (host.endsWith('.' + b)) return true;
    }
    return false;
};

// --- Handles HTTP requests (standard websites) ---
const requestHandler = (clientReq, clientRes) => {
    // Robust URL parsing: handle absolute URLs (explicit proxy) and origin-form (direct proxy)
    let url;
    try {
        if (clientReq.url.startsWith('http://') || clientReq.url.startsWith('https://')) {
            url = new URL(clientReq.url);
        } else {
            const hostHeader = clientReq.headers.host;
            url = new URL(`http://${hostHeader}${clientReq.url}`);
        }
    } catch (err) {
        console.error('[ERROR] Invalid request URL:', clientReq.url, err.message);
        const body = 'Bad Request';
        clientRes.writeHead(400, {
            'Content-Type': 'text/plain',
            'Content-Length': Buffer.byteLength(body),
            'Connection': 'close'
        });
        clientRes.end(body);
        return;
    }

    // Filter: block requests to specific hostnames
    if (isBlockedHost(url.hostname)) {
        console.log(`[FILTER] Blocking HTTP request to ${url.hostname}`);
        const body = 'Access to this site is blocked by the proxy.';
        clientRes.writeHead(403, {
            'Content-Type': 'text/plain',
            'Content-Length': Buffer.byteLength(body),
            'Connection': 'close'
        });
        clientRes.end(body);
        return;
    }

    console.log(`[HTTP] Proxying: ${clientReq.method} ${clientReq.url}`);

    const options = {
        hostname: url.hostname,
        port: url.port || 80, // Default to port 80 for HTTP
        path: url.pathname + url.search,
        method: clientReq.method,
        headers: clientReq.headers, // Forward original headers
    };

    // Make the request to the final destination
    const proxyReq = http.request(options, (proxyRes) => {
            // Send the destination's response headers back to the client (Android)
            clientRes.writeHead(proxyRes.statusCode, proxyRes.headers);
            // Pipe the destination's response body back to the client
            proxyRes.pipe(clientRes, { end: true });
    });

    // Handle errors (e.g., destination server unreachable)
    proxyReq.on('error', (err) => {
        console.error(`[ERROR] HTTP Proxy Error for ${clientReq.url}:`, err.message);
        clientRes.writeHead(500, { 'Content-Type': 'text/plain' });
        clientRes.end('Proxy Error: Could not connect to destination.');
    });

    // Pipe the client's request body (for POST, PUT) to the destination
    clientReq.pipe(proxyReq, { end: true });
};


// --- Handles HTTPS connection requests (Secure websites) ---
const connectHandler = (clientReq, clientSocket, head) => {
    const [hostname, port] = clientReq.url.split(':');

    // Filter: block CONNECT (HTTPS) to specific hostnames
    if (isBlockedHost(hostname)) {
        console.log(`[FILTER] Blocking CONNECT to \x1b[33m${hostname}:${port || 443}\x1b[0m`);
        const body = 'Access to this site is blocked by the proxy.';
        const resp = `HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`;
        clientSocket.write(resp);
        clientSocket.end();
        return;
    }

    console.log(`[HTTPS] Tunneling: CONNECT \x1b[32m${hostname}:${port}\x1b[0m`);

    // Create a tunnel to the destination server
    const serverSocket = net.connect(port || 443, hostname, () => {
        // Acknowledge the connection back to the client
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        // Now, pipe traffic directly between client and destination
        serverSocket.write(head); 
        serverSocket.pipe(clientSocket);
        clientSocket.pipe(serverSocket);
    });

    // Handle errors on both sockets to avoid uncaught exceptions
    const onServerError = (err) => {
        console.error(`[ERROR] HTTPS Tunnel serverSocket ${hostname}:${port}:`, err.message);
        clientSocket.destroy();
        serverSocket.destroy();
    };
    const onClientError = (err) => {
        console.error(`[ERROR] HTTPS Tunnel clientSocket ${hostname}:${port}:`, err.message);
        serverSocket.destroy();
        clientSocket.destroy();
    };

    serverSocket.on('error', onServerError);
    clientSocket.on('error', onClientError);

    // Graceful shutdown on end/close
    serverSocket.on('end', () => clientSocket.end());
    clientSocket.on('end', () => serverSocket.end());
    serverSocket.on('close', () => clientSocket.destroy());
    clientSocket.on('close', () => serverSocket.destroy());
};

const server = http.createServer(requestHandler);
server.on('connect', connectHandler); // Listen for CONNECT method (for HTTPS)

server.listen(PROXY_PORT, () => {
    console.log(`Proxy server running on port ${PROXY_PORT}`);
    console.log('Ensure your firewall allows incoming connections on this port.');
});