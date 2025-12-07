const http = require('http');

const PROXY_PORT = 8080; 

// --- Handles HTTP requests (standard websites) ---
const requestHandler = (clientReq, clientRes) => {
    // Android sends the full URL (e.g., http://google.com/search?q=...) 
    // when using an explicit proxy.
    const fullUrl = clientReq.url;
    const url = new URL(fullUrl);

    console.log(`[HTTP] Proxying: ${clientReq.method} ${fullUrl}`);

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
        console.error(`[ERROR] HTTP Proxy Error for ${fullUrl}:`, err.message);
        clientRes.writeHead(500, { 'Content-Type': 'text/plain' });
        clientRes.end('Proxy Error: Could not connect to destination.');
    });

    // Pipe the client's request body (for POST, PUT) to the destination
    clientReq.pipe(proxyReq, { end: true });
};


// --- Handles HTTPS connection requests (Secure websites) ---
const connectHandler = (clientReq, clientSocket, head) => {
    const [hostname, port] = clientReq.url.split(':');
    console.log(`[HTTPS] Tunneling: CONNECT \x1b[34m${hostname}:${port}\x1b[0m`);

    // Create a tunnel to the destination server
    const serverSocket = net.connect(port || 443, hostname, () => {
        // Acknowledge the connection back to the client
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        // Now, pipe traffic directly between client and destination
        serverSocket.write(head); 
        serverSocket.pipe(clientSocket);
        clientSocket.pipe(serverSocket);
    });

    serverSocket.on('error', (err) => {
        console.error(`[ERROR] HTTPS Tunnel Error for ${hostname}:${port}:`, err.message);
        clientSocket.destroy();
        serverSocket.destroy();
    });

    clientSocket.on('error', err => {
        console.error(`[ERROR] HTTPS Tunnel clientSocket ${hostname}:${port}}:`, err.message);
        serverSocket.destroy();
        clientSocket.destroy();
    });

    serverSocket.on('end', () => clientSocket.end());
    clientSocket.on('end', () => serverSocket.end());
    serverSocket.on('close', () => clientSocket.destroy());
    clientSocket.on('close', () => serverSocket.destroy());
};

const net = require('net');
const server = http.createServer(requestHandler);
server.on('connect', connectHandler); // Listen for CONNECT method (for HTTPS)

server.listen(PROXY_PORT, () => {
    console.log(`Proxy server running on port ${PROXY_PORT}`);
    console.log('Ensure your firewall allows incoming connections on this port.');
});