import { t, type Key } from '../i18n';

export interface FieldSpec {
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (v: number) => void;
}

/**
 * A labelled slider paired with an editable number. Built into an existing
 * `.field` element whose data attributes give the label, unit and decimals.
 */
export class Field {
  private range: HTMLInputElement;
  private input: HTMLInputElement;
  private label: HTMLLabelElement;
  private digits: number;

  constructor(private el: HTMLElement, private spec: FieldSpec) {
    const id = `f-${el.dataset.key}-${Math.random().toString(36).slice(2, 7)}`;
    this.digits = Number(el.dataset.digits ?? (spec.step < 1 ? 1 : 0));
    el.innerHTML = `
      <div class="field-head">
        <label for="${id}"></label>
        <span class="num"><input id="${id}" inputmode="decimal" />${el.dataset.unit ? `<span>${el.dataset.unit}</span>` : ''}</span>
      </div>
      <input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" tabindex="-1" aria-hidden="true" />`;
    this.label = el.querySelector('label')!;
    this.input = el.querySelector('.num input')!;
    this.range = el.querySelector('input[type=range]')!;

    this.range.addEventListener('input', () => this.commit(Number(this.range.value)));
    this.input.addEventListener('change', () => {
      const v = Number(this.input.value.replace(',', '.'));
      if (Number.isFinite(v)) this.commit(v);
      else this.sync();
    });
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const mult = e.shiftKey ? 10 : 1;
      this.commit(this.spec.get() + (e.key === 'ArrowUp' ? 1 : -1) * this.spec.step * mult);
    });
    this.translate();
    this.sync();
  }

  private commit(v: number) {
    const { min, max, step } = this.spec;
    const snapped = Math.round((Math.min(max, Math.max(min, v)) - min) / step) * step + min;
    this.spec.set(Number(snapped.toFixed(4)));
    this.sync();
  }

  translate() {
    this.label.textContent = t(this.el.dataset.label as Key);
    if (this.el.dataset.hint) this.label.title = t(this.el.dataset.hint as Key);
  }

  /** Pull the current value from state into the controls. */
  sync() {
    const v = this.spec.get();
    const { min, max } = this.spec;
    this.range.value = String(v);
    this.range.style.setProperty('--fill', `${((v - min) / (max - min)) * 100}%`);
    if (document.activeElement !== this.input) this.input.value = v.toFixed(this.digits);
  }
}
