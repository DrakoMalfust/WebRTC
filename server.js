
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = 8080;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const clients = new Map();
const startedAt = Date.now();

// Отправка JSON-ответа
function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });

  res.end(JSON.stringify(data));
}

// Список активных пользователей
function getOnlineUsers() {
  return [...clients.entries()]
    .filter(([, ws]) => ws.readyState === WebSocket.OPEN)
    .map(([id]) => ({ id }));
}

// Рассылка списка пользователей
function broadcastUsers() {
  const payload = JSON.stringify({
    type: 'users',
    users: getOnlineUsers().map(user => user.id),
  });

  for (const ws of clients.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

// HTTP-сервер
const server = http.createServer((req, res) => {
  let requestUrl;

  try {
    requestUrl = new URL(
      req.url,
      `http://${req.headers.host || 'localhost'}`
    );
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const pathname = requestUrl.pathname;

  // REST API
  if (pathname.startsWith('/api/')) {
    if (req.method !== 'GET') {
      sendJson(res, 405, {
        error: 'Method Not Allowed',
      });
      return;
    }

    // GET /api/health
    if (pathname === '/api/health') {
      sendJson(res, 200, {
        status: 'ok',
        uptime: Math.floor((Date.now() - startedAt) / 1000),
        timestamp: new Date().toISOString(),
      });
      return;
    }

    // GET /api/users
    if (pathname === '/api/users') {
      const users = getOnlineUsers();

      sendJson(res, 200, {
        count: users.length,
        users,
      });
      return;
    }

    sendJson(res, 404, {
      error: 'API endpoint not found',
    });
    return;
  }

  // Разрешаем только GET и HEAD для статических файлов
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let decodedPath;

  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  if (decodedPath === '/') {
    decodedPath = '/index.html';
  }

  const filePath = path.resolve(PUBLIC_DIR, `.${decodedPath}`);
  const relativePath = path.relative(PUBLIC_DIR, filePath);

  // Защита от выхода за пределы public
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      const statusCode = err.code === 'ENOENT' ? 404 : 500;

      res.writeHead(statusCode);
      res.end(
        statusCode === 404
          ? '404 Not Found'
          : 'Internal Server Error'
      );
      return;
    }

    const contentType =
      MIME_TYPES[path.extname(filePath).toLowerCase()] ||
      'application/octet-stream';

    res.writeHead(200, {
      'Content-Type': contentType,
    });

    res.end(req.method === 'HEAD' ? undefined : content);
  });
});

// WebSocket-сервер
const wss = new WebSocketServer({
  server,
  maxPayload: 64 * 1024,
});

// Допустимые типы сообщений от клиентов
const ALLOWED_MESSAGE_TYPES = new Set([
  'offer',
  'answer',
  'ice',
  'chat',
]);

wss.on('connection', (ws) => {
  const id = crypto.randomUUID();

  clients.set(id, ws);

  console.log(`Пользователь ${id} подключился`);

  ws.send(JSON.stringify({
    type: 'welcome',
    id,
  }));

  broadcastUsers();

  ws.on('message', (data) => {
    let msg;

    try {
      msg = JSON.parse(data.toString());
    } catch {
      console.warn(`Некорректный JSON от ${id}`);
      return;
    }

    // Проверяем структуру сообщения
    if (
      !msg ||
      typeof msg !== 'object' ||
      Array.isArray(msg) ||
      !ALLOWED_MESSAGE_TYPES.has(msg.type) ||
      typeof msg.to !== 'string'
    ) {
      console.warn(`Некорректное сообщение от ${id}`);
      return;
    }

    // Проверяем содержимое сообщения
    if (
      (msg.type === 'offer' && (!msg.offer || typeof msg.offer !== 'object')) ||
      (msg.type === 'answer' && (!msg.answer || typeof msg.answer !== 'object')) ||
      (msg.type === 'ice' && (!msg.candidate || typeof msg.candidate !== 'object')) ||
      (msg.type === 'chat' && (
        typeof msg.text !== 'string' ||
        msg.text.length === 0 ||
        msg.text.length > 4000
      ))
    ) {
      console.warn(`Некорректные данные от ${id}`);
      return;
    }

    const target = clients.get(msg.to);

    if (target && target.readyState === WebSocket.OPEN) {
      target.send(JSON.stringify({
        ...msg,
        from: id,
      }));
    }
  });

  ws.on('close', () => {
    clients.delete(id);

    // Уведомляем остальных пользователей
    const payload = JSON.stringify({
      type: 'peer-disconnected',
      id,
    });

    for (const client of clients.values()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }

    broadcastUsers();

    console.log(`Пользователь ${id} отключился`);
  });

  ws.on('error', (error) => {
    console.error(`WebSocket error (${id}):`, error.message);
  });
});

server.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
