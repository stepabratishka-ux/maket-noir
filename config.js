// Configurator (style + options, live preview on the cabin photo) and the request form that receives the result.
import { cabinStyle, cabinLight, cabinOption } from './cabin.js';
import { initForm } from './form.js';


const $ = (s) => document.querySelector(s);
const STYLE = { matterhorn: 'Matterhorn', everest: 'Everest', dome: 'Dôme du Goûter' };
const state = { style: 'matterhorn' };
const opts = () => [...document.querySelectorAll('[data-opt]')].filter((i) => i.checked).map((i) => i.dataset.name);
const plural = (n) => (n === 1 ? 'опция' : n >= 2 && n <= 4 ? 'опции' : 'опций');

function summary() {
  const o = opts();
  $('#cfg-summary').textContent = `${STYLE[state.style]} · ${o.length} ${plural(o.length)}`;
  $('#f-config').textContent = `${STYLE[state.style]}${o.length ? ': ' + o.join(', ').toLowerCase() : ', без опций'}`;
}

export function initConfigurator() {
  const styles = [...document.querySelectorAll('[data-style]')];
  styles.forEach((b) => b.addEventListener('click', () => {
    if (state.style === b.dataset.style) return;
    state.style = b.dataset.style;
    styles.forEach((x) => x.setAttribute('aria-pressed', x === b));
    cabinStyle(state.style); summary();
  }));
  document.querySelectorAll('[data-opt]').forEach((i) => i.addEventListener('change', () => {
    if (i.dataset.opt === 'ceiling') cabinLight(i.checked); else cabinOption(i.dataset.opt, i.checked);
    summary();
  }));
  summary();

  initForm();
}
