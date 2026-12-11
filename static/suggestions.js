const groups = [
  ['Productividad', 'M4 6h16M4 12h10M4 18h7', [
    'Organiza mi semana para ser más productivo.',
    'Convierte mis ideas en un plan de acción.',
    'Redacta un correo electrónico profesional.',
  ]],
  ['Programación y tecnología', 'm8 6-6 6 6 6m8-12 6 6-6 6', [
    'Ayúdame a desarrollar una aplicación desde cero.',
    'Analiza mi código y encuentra errores.',
    'Diseña la arquitectura de un producto digital.',
  ]],
  ['Negocios y emprendimiento', 'M4 20V9h16v11zm4-11V5h8v4', [
    'Diseña un modelo de negocio escalable.',
    'Analiza la viabilidad de una idea empresarial.',
    'Crea una estrategia de lanzamiento para una startup.',
  ]],
  ['Aprendizaje', 'M12 20V6M3 5h5l4 2 4-2h5v13h-5l-4 2-4-2H3z', [
    'Explícame un concepto complejo de forma sencilla.',
    'Prepárame para un examen.',
    'Diseña un plan de aprendizaje personalizado.',
  ]],
  ['Análisis y razonamiento', 'm3 17 6-6 4 3 8-9m-6 0h6v6', [
    'Analiza un problema desde diferentes perspectivas.',
    'Compara alternativas y ayúdame a tomar una decisión.',
    'Cuestiona mis argumentos y detecta sus puntos débiles.',
  ]],
  ['Creatividad', 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z', [
    'Desarrolla una identidad para mi marca.',
    'Genera ideas originales para un proyecto.',
    'Transforma una idea en una propuesta profesional.',
  ]],
  ['Economía y finanzas', 'M4 20h16M6 17v-5m6 5V4m6 13V8', [
    'Explícame cómo funciona una empresa.',
    'Analiza la rentabilidad de un modelo de negocio.',
    'Ayúdame a elaborar un presupuesto.',
  ]],
];

export function setupSuggestions(container, more, input) {
  const prompts = [0, 1, 2].flatMap(index =>
    groups.map(([category, icon, options]) => ({ category, icon, text: options[index] })),
  );
  const namespace = 'http://www.w3.org/2000/svg';
  let page = 0;

  function show() {
    const boundaries = [0, 6, 11, 16, 21];
    const options = prompts.slice(boundaries[page], boundaries[page + 1]);
    container.replaceChildren(...options.map(({ category, icon, text }) => {
      const button = document.createElement('button');
      button.type = 'button';
      const svg = document.createElementNS(namespace, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(namespace, 'path');
      path.setAttribute('d', icon);
      svg.append(path);
      const label = document.createElement('span');
      label.textContent = category;
      const copy = document.createElement('span');
      copy.append(label, text);
      button.append(svg, copy);
      button.addEventListener('click', () => {
        input.value = text;
        input.focus({ preventScroll: true });
      });
      return button;
    }));
  }

  function next() {
    page = (page + 1) % 4;
    show();
  }

  more.addEventListener('click', next);
  show();
  return next;
}
