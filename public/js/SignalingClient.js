
export class SignalingClient {
  constructor(url) {
    this.url = url;
    this.socket = null;
    this.handlers = {};
  }

  connect() {
    this.socket = new WebSocket(this.url);

    this.socket.onopen = () => {
      console.log('WebSocket подключён');
    };

    this.socket.onclose = () => {
      console.log('WebSocket отключён');
    };

    this.socket.onerror = (error) => {
      console.error('WebSocket error:', error);
    };

    this.socket.onmessage = (event) => {
      let message;

      try {
        message = JSON.parse(event.data);
      } catch {
        console.error('Некорректное сообщение от сервера');
        return;
      }

      const handler = this.handlers[message.type];

      if (handler) {
        handler(message);
      }
    };
  }

  on(type, callback) {
    this.handlers[type] = callback;
  }

  send(message) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      console.warn('WebSocket ещё не готов к отправке');
      return false;
    }

    this.socket.send(JSON.stringify(message));
    return true;
  }

  disconnect() {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
