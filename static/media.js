const get = id => document.getElementById(id);
const images = '.jpg,.jpeg,.png,.webp';
const documents = '.pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.py,.js,.jsx,.ts,.tsx,.html,.css,.json,.xml,.yaml,.yml,.sql,.java,.c,.cpp,.h,.cs,.go,.rs,.rb,.php,.sh,.swift,.kt,.r,.toml';

function imageStore(write, key, blob) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('prince-visuals', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('images');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('images', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('images');
      const request = write ? (blob ? store.put(blob, key) : store.delete(key)) : store.get(key);
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

export async function requestMedia(media, prompt, signal) {
  const body = new FormData();
  body.append('mode', media.mode);
  body.append('prompt', prompt.slice(0, 6000));
  for (const file of media.files) body.append('files', file);
  const response = await fetch('/api/prince/media', { method: 'POST', body, signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'No se ha podido procesar esta operación.');
  if (!data.image) return { role: 'assistant', content: data.text };
  const imageId = crypto.randomUUID();
  const bytes = Uint8Array.from(atob(data.image), char => char.charCodeAt(0));
  const blob = new Blob([bytes], {type:'image/jpeg'});
  await imageStore(true, imageId, blob);
  return { role: 'assistant', content: data.text, imageId };
}

export function removeMedia(messages) {
  for (const message of messages) {
    if (message.imageId) imageStore(true, message.imageId).catch(() => {});
  }
}

export function setupMedia(input, notice, canEdit) {
  const menu = get('media-menu');
  if (!menu) return null;
  const preview = get('media-preview');
  const picker = get('media-files');
  let files = [];
  let urls = [];
  let mode = '';

  function draw() {
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    preview.replaceChildren();
    preview.hidden = !mode;
    if (!mode) return;
    const label = document.createElement('span');
    label.textContent = {create:'Crear imagen', edit:'Editar imagen', analyze:'Analizar adjuntos'}[mode];
    preview.append(label);
    for (const file of files) {
      const item = document.createElement('span');
      if (/\.(jpe?g|png|webp)$/i.test(file.name)) {
        const image = document.createElement('img');
        const url = URL.createObjectURL(file);
        urls.push(url);
        image.src = url;
        image.alt = '';
        item.append(image);
      }
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'quiet';
      remove.textContent = file.name + ' ×';
      remove.setAttribute('aria-label', 'Quitar ' + file.name);
      remove.onclick = () => {
        files = files.filter(value => value !== file);
        if (!files.length) mode = '';
        draw();
      };
      item.append(remove);
      preview.append(item);
    }
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'quiet';
    clear.textContent = 'Cancelar';
    clear.onclick = reset;
    preview.append(clear);
  }

  function reset() {
    files = [];
    mode = '';
    draw();
  }

  function choose(kind, keepOpen = false) {
    menu.open = false;
    if (kind === 'create') {
      reset();
      mode = 'create';
      draw();
      input.focus({preventScroll:true});
      return;
    }
    picker.accept = kind === 'documents' ? documents : images;
    picker.multiple = !['edit','camera'].includes(kind);
    if (kind === 'camera') picker.setAttribute('capture', 'environment');
    else picker.removeAttribute('capture');
    picker.value = '';
    picker.onchange = () => {
      if (!picker.files.length) return;
      const nextMode = kind === 'edit' ? 'edit' : 'analyze';
      const next = [...(mode === nextMode && nextMode === 'analyze' ? files : []), ...picker.files];
      if (next.length > 4 || next.some(file => file.size > 5 * 1024 * 1024)
          || next.reduce((bytes, file) => bytes + file.size, 0) > 11 * 1024 * 1024) {
        notice('Máximo 4 archivos, 5 MB por archivo y 11 MB en total.');
        return;
      }
      mode = nextMode;
      files = next;
      draw();
      if (!keepOpen) input.focus({preventScroll:true});
    };
    picker.click();
  }

  for (const button of menu.querySelectorAll('[data-media]')) {
    button.onclick = () => choose(button.dataset.media);
  }
  get('suggest-image').onclick = () => {
    input.value = 'Crea una ilustración para mi proyecto. Tema y estilo: ';
    choose('create');
  };
  get('suggest-document').onclick = () => {
    input.value = 'Resume mi documento y extrae sus ideas clave.';
    choose('documents');
  };

  async function showImage(body, id) {
    try {
      const imageBlob = await imageStore(false, id);
      if (!imageBlob || !body.isConnected) return;
      const url = URL.createObjectURL(imageBlob);
      const image = document.createElement('img');
      image.src = url;
      image.alt = 'Imagen de Prince AI';
      const expand = document.createElement('a');
      expand.href = url;
      expand.target = '_blank';
      expand.rel = 'noopener';
      expand.setAttribute('aria-label','Ampliar imagen');
      expand.append(image);
      const download = document.createElement('a');
      download.href = url;
      download.download = 'prince-ai.jpg';
      download.textContent = 'Descargar';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'quiet';
      edit.textContent = 'Modificar imagen';
      edit.onclick = () => {
        if (!canEdit()) return;
        mode = 'edit';
        files = [new File([imageBlob], 'prince-ai.jpg', {type:'image/jpeg'})];
        draw();
        input.focus({preventScroll:true});
      };
      const figure = document.createElement('figure');
      figure.className = 'media-result';
      figure.append(expand, download, edit);
      body.after(figure);
      const observer = new MutationObserver(() => {
        if (figure.isConnected) return;
        observer.disconnect();
        URL.revokeObjectURL(url);
      });
      observer.observe(get('messages'), {childList:true,subtree:true});
    } catch {
      notice('No se pudo recuperar la imagen de este navegador.');
    }
  }
  return { reset, showImage, current: () => mode ? {mode, files:[...files]} : null };
}
