
export class PeerConnectionManager {
  constructor({ onStatus, onMessage, onIceCandidate }) {
    this.pc = null;
    this.dc = null;
    this.peerId = null;

    this.remoteDescriptionSet = false;
    this.pendingCandidates = [];

    this.onStatus = onStatus;
    this.onMessage = onMessage;
    this.onIceCandidate = onIceCandidate;
  }

  // Создание WebRTC-соединения
  createConnection() {
    this.pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
      ],
    });

    this.pc.onicecandidate = (event) => {
      if (event.candidate && this.peerId) {
        this.onIceCandidate(
          this.peerId,
          event.candidate
        );
      }
    };

    this.pc.onconnectionstatechange = () => {
      console.log(
        'WebRTC state:',
        this.pc.connectionState
      );

      if (this.pc.connectionState === 'failed') {
        this.onStatus('P2P соединение не удалось');
      }
    };

    return this.pc;
  }

  // Инициатор создаёт соединение
  async connect(peerId) {
    this.close();

    this.peerId = peerId;
    this.onStatus('Подключение...');

    const pc = this.createConnection();

    this.dc = pc.createDataChannel('chat');
    this.setupDataChannel(this.dc);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    return offer;
  }

  // Получение Offer
  async handleOffer(msg) {
    const earlyCandidates = this.pendingCandidates.filter(
      item => item.from === msg.from
    );

    this.close();

    this.pendingCandidates = earlyCandidates;
    this.peerId = msg.from;
    this.onStatus('Подключение...');

    const pc = this.createConnection();

    pc.ondatachannel = (event) => {
      this.dc = event.channel;
      this.setupDataChannel(this.dc);
    };

    await pc.setRemoteDescription(msg.offer);

    this.remoteDescriptionSet = true;
    await this.flushCandidates();

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    return answer;
  }

  // Получение Answer
  async handleAnswer(answer) {
    if (!this.pc) return;

    await this.pc.setRemoteDescription(answer);

    this.remoteDescriptionSet = true;
    await this.flushCandidates();
  }

  // Получение ICE-кандидата
  async handleIce(from, candidate) {
    if (this.peerId && from !== this.peerId) {
      return;
    }

    if (!this.pc || !this.remoteDescriptionSet) {
      this.pendingCandidates.push({
        from,
        candidate,
      });
      return;
    }

    await this.pc.addIceCandidate(candidate);
  }

  // Добавление отложенных ICE-кандидатов
  async flushCandidates() {
    const candidates = this.pendingCandidates.filter(
      item => item.from === this.peerId
    );

    this.pendingCandidates = [];

    for (const item of candidates) {
      try {
        await this.pc.addIceCandidate(item.candidate);
      } catch (error) {
        console.error('ICE candidate error:', error);
      }
    }
  }

  // Настройка DataChannel
  setupDataChannel(channel) {
    channel.onopen = () => {
      this.onStatus('P2P соединение установлено');
    };

    channel.onclose = () => {
      // Не перезаписываем статус, если всё соединение уже закрывается
      if (this.peerId) {
        this.onStatus('P2P соединение закрыто');
      }
    };

    channel.onerror = (event) => {
      const error = event.error;

      if (error?.name === 'OperationError' &&
        error?.message?.includes('Close called')) {
        return;
      }

      console.error('DataChannel error:', error);
    };

    channel.onmessage = (event) => {
      this.onMessage(event.data);
    };
  }

  // Отправка сообщения напрямую
  sendMessage(text) {
    if (!this.dc || this.dc.readyState !== 'open') {
      return false;
    }

    this.dc.send(text);
    return true;
  }
  // Закрытие только P2P-канала
  closeDataChannel() {
    if (!this.dc) {
      return;
    }

    const channel = this.dc;
    this.dc = null;

    channel.close();
  }

  // Закрытие соединения
  close() {
    if (this.dc) {
      this.dc.close();
      this.dc = null;
    }

    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }

    this.peerId = null;
    this.remoteDescriptionSet = false;
    this.pendingCandidates = [];
  }
}
