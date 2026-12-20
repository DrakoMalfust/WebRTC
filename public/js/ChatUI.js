
export class ChatUI {
  constructor() {
    this.elements = {
      myId: document.getElementById('myId'),
      peerId: document.getElementById('peerId'),
      connectBtn: document.getElementById('connectBtn'),
      status: document.getElementById('status'),
      messages: document.getElementById('messages'),
      msgInput: document.getElementById('msgInput'),
      sendBtn: document.getElementById('sendBtn'),
    };

    this.checkElements();
  }

  checkElements() {
    for (const [name, element] of Object.entries(this.elements)) {
      if (!element) {
        throw new Error(`DOM-элемент "${name}" не найден`);
      }
    }
  }

  setMyId(id) {
    this.elements.myId.textContent = id;
  }

  setStatus(status) {
    this.elements.status.textContent = status;
  }

  getPeerId() {
    return this.elements.peerId.value.trim();
  }

  getMessageText() {
    return this.elements.msgInput.value.trim();
  }

  clearMessageInput() {
    this.elements.msgInput.value = '';
  }

  addMessage(who, text) {
    const li = document.createElement('li');

    li.classList.add(
      who === 'me' ? 'message--me' : 'message--peer'
    );
    const prefix = who === 'me' ? 'Я' : 'Собеседник';

    li.textContent = `${prefix}: ${text}`;
    this.elements.messages.appendChild(li);
  }

  onConnect(callback) {
    this.elements.connectBtn.addEventListener('click', callback);
  }

  onSend(callback) {
    this.elements.sendBtn.addEventListener('click', callback);
  }
}
