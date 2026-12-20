
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (pathname === '/') pathname = '/index.html';

  const filePath = path.resolve(PUBLIC_DIR, `.${pathname}`);
  const relativePath = path.relative(PUBLIC_DIR, filePath);

  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      res.end(err.code === 'ENOENT' ? '404 Not Found' : 'Internal Server Error');
      return;
    }

    const contentType =
      MIME_TYPES[path.extname(filePath).toLowerCase()] ??
      'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(req.method === 'HEAD' ? undefined : content);
  });
});

const wss = new WebSocketServer({ server });
const clients = new Map();

const broadcastUsers = () => {
  const payload = JSON.stringify({
    type: 'users',
    users: [...clients.keys()],
  });

  for (const ws of clients.values()) {
    if (ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  }
};

wss.on('connection', (ws) => {
  const id = Math.random().toString(36).slice(2, 9);
  clients.set(id, ws);

  ws.send(JSON.stringify({ type: 'welcome', id }));
  broadcastUsers();

  ws.on('message', (data) => {
    let msg;

    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    const target = clients.get(msg.to);

    if (target && target.readyState === target.OPEN) {
      target.send(JSON.stringify({ ...msg, from: id }));
    }
  });

  ws.on('close', () => {
  clients.delete(id);

  // Сообщаем остальным клиентам об отключении пользователя
  const payload = JSON.stringify({
    type: 'peer-disconnected',
    id,
  });

  for (const client of clients.values()) {
    if (client.readyState === client.OPEN) {
      client.send(payload);
    }
  }

  broadcastUsers();

  console.log(`Пользователь ${id} отключился`);
});
});

const PORT = 8080;

server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
