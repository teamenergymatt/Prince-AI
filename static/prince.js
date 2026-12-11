import { setupMedia, requestMedia, removeMedia } from './media.js';
import { setupSuggestions } from './suggestions.js';
import { currentTheme, saveTheme } from './theme.js';

const get = id => document.getElementById(id);
const input = get('message');
const messages = get('messages');
const scroll = get('scroll');
const jump = get('jump-to-latest');
const rotateSuggestions = setupSuggestions(get('suggestions'), get('more-suggestions'), input);
let followLatest = true;
let lastFollowPosition = null;
let scrollFrame = 0;
const historyKey = 'prince.conversations.v1';
const defaultNotice = document.body.dataset.available === 'no'
  ? 'El asistente aún no está conectado al proveedor.'
  : '';
const setNotice = message => { get('notice').textContent = message; };
let state = { conversations: [], active: null, imported: false };
let pending;
const mediaTools = setupMedia(input, setNotice, () => !pending);
let editIndex;
let dialogAction;
const markup = new Map();

try {
  const saved = JSON.parse(localStorage.getItem(historyKey));
  if (Array.isArray(saved?.conversations)) state = saved;
} catch {
  setNotice('No se pudo leer el historial de este navegador.');
}

const params = new URL(location.href);
if (params.searchParams.has('new')) {
  state.active = null;
  params.searchParams.delete('new');
  window.history.replaceState(null, '', params);
}

function persist() {
  try {
    localStorage.setItem(historyKey, JSON.stringify(state));
    return true;
  } catch {
    setNotice('El navegador no pudo guardar el historial. Los cambios siguen disponibles en esta pestaña.');
    return false;
  }
}

if (!state.imported) {
  const legacy = JSON.parse(get('legacy').content.textContent);
  if (legacy.length) {
    const conversation = { id: crypto.randomUUID(), title: 'Conversación anterior', messages: legacy };
    state.conversations.push(conversation);
    state.active ||= conversation.id;
    state.imported = true;
    persist();
  }
}

function active() {
  return state.conversations.find(item => item.id === state.active);
}

function button(label, handler, className = 'quiet') {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = label;
  node.addEventListener('click', handler);
  return node;
}

function sidebar(open) {
  document.body.classList.toggle('menu-open', open);
  get('scrim').hidden = !open;
  get('open-menu').setAttribute('aria-expanded', String(open));
}

function select(id) {
  mediaTools?.reset();
  state.active = id;
  editIndex = undefined;
  input.value = '';
  sidebar(false);
  persist();
  render();
}

function renderHistory() {
  const nav = get('history');
  nav.replaceChildren();
  for (const conversation of state.conversations) {
    const row = document.createElement('div');
    row.className = 'history-row';
    const open = button(conversation.title, () => select(conversation.id), 'history-title');
    open.title = conversation.title;
    if (conversation.id === state.active) open.setAttribute('aria-current', 'true');
    const actions = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '⋯';
    summary.setAttribute('aria-label', 'Opciones de ' + conversation.title);
    const menu = document.createElement('div');
    menu.append(
      button('Renombrar', () => showDialog(conversation, false)),
      button('Eliminar', () => showDialog(conversation, true)),
    );
    actions.append(summary, menu);
    row.append(open, actions);
    nav.append(row);
  }
}

async function requestMarkup(source, signal) {
  const response = await fetch('/api/prince/markup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: source }),
    signal,
  });
  if (!response.ok) throw new Error('No se pudo formatear el mensaje.');
  return (await response.json()).html;
}

function addCodeCopy(body) {
  for (const code of body.querySelectorAll('pre > code')) {
    const block = code.parentElement;
    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    block.before(wrapper);
    wrapper.append(button('Copiar código', () => copyText(code.textContent)), block);
  }
}

async function formatMessage(body, source) {
  try {
    if (!markup.has(source)) rememberMarkup(source, await requestMarkup(source));
    if (body.isConnected) {
      body.innerHTML = markup.get(source);
      addCodeCopy(body);
      refreshScroll();
    }
  } catch {
    body.textContent = source;
  }
}

function rememberMarkup(source, html) {
  if (markup.size >= 80) markup.delete(markup.keys().next().value);
  markup.set(source, html);
}

async function copyText(content) {
  try {
    await navigator.clipboard.writeText(content);
    setNotice('Copiado.');
  } catch {
    setNotice('El navegador no permitió copiar el mensaje.');
  }
}

function addMessage(message, index, conversation) {
  const article = document.createElement('article');
  article.className = 'message ' + message.role;
  const body = document.createElement('div');
  body.className = 'message-content';
  const label = document.createElement('div');
  label.className = 'message-label';
  if (message.role === 'assistant') {
    const avatar = document.createElement('img');
    avatar.src = '/static/prince-mark.svg';
    avatar.alt = '';
    avatar.width = 23;
    avatar.height = 23;
    label.append(avatar);
  }
  label.append(message.role === 'assistant' ? 'Prince AI' : 'Tú');
  article.append(label, body);
  messages.append(article);
  if (message.loading) {
    article.classList.add('loading');
    body.textContent = 'Preparando respuesta…';
    body.setAttribute('aria-live', 'off');
    return body;
  }
  if (message.role === 'assistant') {
    if (markup.has(message.content)) {
      body.innerHTML = markup.get(message.content);
      addCodeCopy(body);
    } else {
      body.textContent = message.content;
      formatMessage(body, message.content);
    }
  }
  else body.textContent = message.content;

  const actions = document.createElement('div');
  actions.className = 'message-actions';
  actions.append(button('Copiar', () => copyText(message.content)));
  if (message.role === 'user') {
    const edit = button('Editar', () => {
      editIndex = index;
      input.value = message.content;
      get('cancel-edit').hidden = false;
      get('send').textContent = 'Enviar edición';
      input.focus();
    });
    edit.disabled = Boolean(pending);
    actions.append(edit);
    if (!pending && !message.mediaMode && !message.imageId && !conversation.messages[index - 1]?.mediaMode && index === conversation.messages.length - 1) {
      actions.append(button('Volver a intentar', () => generate(conversation, index + 1)));
    }
  } else if (!pending && !message.mediaMode && !message.imageId && !conversation.messages[index - 1]?.mediaMode && index === conversation.messages.length - 1) {
    actions.append(button('Regenerar', () => generate(conversation, index)));
  }
  article.append(actions);
  if (message.imageId) mediaTools?.showImage(body, message.imageId);
}

function nearBottom() {
  return scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 24;
}

function updateJump() {
  jump.hidden = messages.hidden || nearBottom();
}

function refreshScroll() {
  if (scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = 0;
    if (followLatest) {
      scroll.scrollTop = scroll.scrollHeight;
      lastFollowPosition = scroll.scrollTop;
    }
    updateJump();
  });
}

scroll.addEventListener('scroll', () => {
  if (scroll.scrollTop !== lastFollowPosition) {
    followLatest = nearBottom();
    lastFollowPosition = null;
  }
  updateJump();
}, { passive: true });
jump.addEventListener('click', () => {
  followLatest = true;
  scroll.focus({ preventScroll: true });
  refreshScroll();
});
new ResizeObserver(refreshScroll).observe(scroll);

const viewport = window.visualViewport;
if (viewport) {
  const syncViewport = () => {
    const style = document.body.style;
    if (viewport.scale === 1) {
      style.setProperty('--visual-height', viewport.height + 'px');
      style.setProperty('--visual-top', viewport.offsetTop + 'px');
    } else {
      style.removeProperty('--visual-height');
      style.removeProperty('--visual-top');
    }
  };
  viewport.addEventListener('resize', syncViewport);
  viewport.addEventListener('scroll', syncViewport);
  syncViewport();
}

function renderThread() {
  const conversation = active();
  const busy = pending?.conversation === conversation && Boolean(pending);
  get('title').textContent = conversation?.title || 'Prince AI';
  get('welcome').hidden = Boolean(conversation);
  messages.hidden = !conversation;
  const offset = scroll.scrollTop;
  messages.replaceChildren();
  if (conversation) {
    const shown = busy ? conversation.messages.slice(0, pending.index) : conversation.messages;
    shown.forEach((message, index) => addMessage(message, index, conversation));
    if (busy) {
      pending.body = addMessage({ role: 'assistant', loading: true }, pending.index, conversation);
      if (pending.html) pending.body.innerHTML = pending.html;
    }
  }
  get('send').hidden = busy;
  get('send').disabled = Boolean(pending);
  get('send').textContent = editIndex === undefined ? 'Enviar' : 'Enviar edición';
  get('stop').hidden = !busy;
  get('cancel-edit').hidden = editIndex === undefined;
  if (!followLatest) scroll.scrollTop = offset;
  refreshScroll();
}

function render() {
  followLatest = true;
  renderHistory();
  renderThread();
}

function showDialog(conversation, removing) {
  const dialog = get('conversation-dialog');
  document.querySelectorAll('#history details[open]').forEach(item => { item.open = false; });
  dialogAction = { conversation, removing };
  get('dialog-title').textContent = removing ? 'Eliminar conversación' : 'Renombrar conversación';
  get('rename-label').hidden = removing;
  const field = get('rename-value');
  field.hidden = removing;
  field.required = !removing;
  field.value = conversation.title;
  get('delete-description').hidden = !removing;
  get('confirm-dialog').textContent = removing ? 'Eliminar' : 'Guardar';
  dialog.showModal();
  (removing ? get('cancel-dialog') : field).focus();
}

get('conversation-form').addEventListener('submit', event => {
  event.preventDefault();
  const { conversation, removing } = dialogAction;
  if (removing) {
    if (pending?.conversation === conversation) pending.controller.abort();
    removeMedia(conversation.messages.filter(message => !state.conversations.some(other => other !== conversation && other.messages.some(item => item.imageId === message.imageId))));
    state.conversations = state.conversations.filter(item => item !== conversation);
    if (state.active === conversation.id) state.active = null;
    editIndex = undefined;
  } else {
    const name = get('rename-value').value.trim();
    if (!name) return;
    conversation.title = name;
  }
  get('conversation-dialog').close();
  persist();
  render();
});

function contextFor(conversation, index) {
  const context = [];
  let bytes = 0;
  const encoder = new TextEncoder();
  for (const message of conversation.messages.slice(0, index).slice(-41).reverse()) {
    const text = message.content.slice(0, 24000);
    const item = { role: message.role, content: text };
    bytes += encoder.encode(JSON.stringify(item)).length;
    if (bytes > 115000) break;
    context.unshift(item);
  }
  return context;
}

function paint(draft, html) {
  draft.html = html;
  if (draft.conversation !== active() || !draft.body?.isConnected) return;
  draft.body.innerHTML = html;
  refreshScroll();
}

async function generate(conversation, index, media) {
  if (pending) return;
  const draft = { conversation, index, controller: new AbortController(), text: '' };
  pending = draft;
  setNotice('');
  render();
  try {
    if (media) {
      const result = await requestMedia(media, conversation.messages[index - 1].content, draft.controller.signal);
      if (state.conversations.includes(conversation) && !draft.controller.signal.aborted) {
        conversation.messages.splice(index, Infinity, result);
        persist();
      } else removeMedia([result]);
      return;
    }
    const response = await fetch('/api/prince/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: contextFor(conversation, index) }),
      signal: draft.controller.signal,
    });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'No se pudo conectar con Prince AI.');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      while (!draft.completed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.type === 'delta') {
            draft.text += event.text;
          } else if (event.type === 'preview') {
            paint(draft, event.html);
          } else if (event.type === 'done') {
            draft.completed = true;
            rememberMarkup(draft.text, event.html);
            conversation.messages.splice(index, Infinity, { role: 'assistant', content: draft.text });
            persist();
          } else if (event.type === 'error') {
            throw new Error(event.message);
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (!draft.completed) throw new Error('La conexión se interrumpió. Puedes volver a intentarlo.');
  } catch (error) {
    if (draft.controller.signal.aborted) {
      setNotice('Generación detenida.');
      if (draft.text.trim() && index === conversation.messages.length && state.conversations.includes(conversation)) {
        conversation.messages.push({ role: 'assistant', content: draft.text });
        persist();
      }
    } else {
      setNotice(error.name === 'TypeError' ? 'No hay conexión con Prince AI. Puedes volver a intentarlo.' : error.message);
    }
  } finally {
    pending = undefined;
    renderHistory();
    renderThread();
    refreshScroll();
  }
}

get('composer').addEventListener('submit', event => {
  event.preventDefault();
  const content = input.value.trim();
  if (!content || pending) return;
  let conversation = active();
  if (!conversation || editIndex !== undefined) {
    const prefix = editIndex === undefined ? [] : conversation.messages.slice(0, editIndex);
    const title = content.replace(/\s+/g, ' ').slice(0, 64);
    conversation = { id: crypto.randomUUID(), title, messages: prefix };
    state.conversations.unshift(conversation);
    state.active = conversation.id;
  }
  const media = mediaTools?.current();
  if (media && content.length > 6000) {
    setNotice('El mensaje con adjuntos o generación admite hasta 6.000 caracteres.');
    return;
  }
  conversation.messages.push({ role: 'user', content, ...(media ? {mediaMode:media.mode} : {}) });
  mediaTools?.reset();
  input.value = '';
  editIndex = undefined;
  persist();
  generate(conversation, conversation.messages.length, media);
});

input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!pending) get('composer').requestSubmit();
  }
});
get('cancel-edit').addEventListener('click', () => {
  editIndex = undefined;
  input.value = '';
  renderThread();
  input.focus();
});
get('cancel-dialog').addEventListener('click', () => get('conversation-dialog').close());
get('stop').addEventListener('click', () => pending?.controller.abort());
get('new-chat').addEventListener('click', () => { rotateSuggestions(); select(null); input.focus({ preventScroll: true }); });
get('open-menu').addEventListener('click', () => { sidebar(true); get('close-menu').focus(); });
for (const control of [get('close-menu'), get('scrim')]) {
  control.addEventListener('click', () => { sidebar(false); get('open-menu').focus(); });
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && document.body.classList.contains('menu-open') && !document.querySelector('dialog[open]')) {
    sidebar(false);
    get('open-menu').focus();
  }
});
get('settings-button').addEventListener('click', () => get('settings').showModal());
get('theme').value = currentTheme();
get('theme').addEventListener('change', event => saveTheme(event.target.value));
if (!get('notice').textContent) setNotice(defaultNotice);
render();
