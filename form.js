// The request form (no three.js here: it also works on the static page without WebGL).
// Where requests go. Empty = the form opens a ready e-mail to the sales address instead of posting.
const FORM_ENDPOINT = '';
const SALES = 'sales@luxaria.ru';
const $ = (s) => document.querySelector(s);

export function initForm() {
  const form = $('#cta-form'), note = $('#cta-note'), name = $('#f-name'), tel = $('#f-tel'), ok = $('#f-ok');
  const err = (el, on) => { el.setAttribute('aria-invalid', on); return on; };
  tel.addEventListener('input', () => {              // +7 (900) 000-00-00 while typing
    let d = tel.value.replace(/\D/g, '');
    if (!d || d === '7') { if (!d) tel.value = ''; return; }
    if (d[0] === '8') d = '7' + d.slice(1);
    if (d[0] !== '7') d = '7' + d;
    d = d.slice(0, 11);
    tel.value = '+7 (' + d.slice(1, 4) + (d.length > 4 ? ') ' + d.slice(4, 7) : '') + (d.length > 7 ? '-' + d.slice(7, 9) : '') + (d.length > 9 ? '-' + d.slice(9, 11) : '');
  });
  [name, tel].forEach((el) => el.addEventListener('input', () => el.removeAttribute('aria-invalid')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const badName = err(name, name.value.trim().length < 2), badTel = err(tel, tel.value.replace(/\D/g, '').length !== 11);
    const badOk = !ok.checked;
    note.classList.toggle('bad', badName || badTel || badOk);
    if (badOk && !badName && !badTel) { note.textContent = 'Отметьте согласие на обработку персональных данных.'; ok.focus({ preventScroll: true }); return; }
    if (badName || badTel) {
      note.textContent = badName && badTel ? 'Укажите имя и телефон.' : badName ? 'Укажите имя.' : 'Проверьте номер: нужно 11 цифр.';
      (badName ? name : tel).focus({ preventScroll: true });
      return;
    }
    const data = { name: name.value.trim(), phone: tel.value, car: $('#f-car').value, config: $('#f-config').textContent };
    if (FORM_ENDPOINT) {
      note.textContent = 'Отправляем…';
      try {
        const r = await fetch(FORM_ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
        if (!r.ok) throw new Error(r.status);
        note.textContent = 'Заявка отправлена. Перезвоним в рабочее время.'; form.reset();
      } catch {
        note.classList.add('bad'); note.textContent = 'Не получилось отправить. Позвоните: 8 (800) 600-08-22.';
      }
      return;
    }
    const body = `Имя: ${data.name}\nТелефон: ${data.phone}\nАвтомобиль: ${data.car}\nКомплектация: ${data.config}`;
    const a = document.createElement('a');
    a.href = `mailto:${SALES}?subject=${encodeURIComponent('Заявка с сайта')}&body=${encodeURIComponent(body)}`;
    a.click();
    note.textContent = `Заявка ещё не отправлена. Если открылось письмо, отправьте его. Если нет, напишите на ${SALES} или позвоните: 8 (800) 600-08-22.`;
  });
}
