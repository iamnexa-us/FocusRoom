// Ambient sound mixer: layer chips, per-layer volume slider, mute state.
import { $, $$ } from './dom.js';
import { toggleLayer, setLayerVolume } from '../core/actions.js';
import { LAYER_META } from '../core/constants.js';
import { toast } from './toast.js';

export function createMixerView({ root, store, audio }) {
  const chips = $$('.chip', root);
  const slider = $('#volumeSlider', root);
  const label = $('#volumeLabel', root);

  function render(state) {
    const { mixer } = state;
    for (const c of chips) {
      const layer = c.dataset.layer;
      const on = (mixer.layers[layer] || 0) > 0;
      c.classList.toggle('is-active', on);
      c.classList.toggle('is-selected', layer === mixer.selected);
      c.setAttribute('aria-pressed', String(on));
    }
    const meta = LAYER_META[mixer.selected] || LAYER_META.rain;
    label.textContent = meta.label;
    slider.value = String(Math.round((mixer.layers[mixer.selected] || 0) * 100));
    slider.style.setProperty('--pct', `${slider.value}%`);
    slider.setAttribute('aria-label', `${meta.label} volume`);
  }

  for (const c of chips) {
    c.addEventListener('click', () => {
      const layer = c.dataset.layer;
      audio.ensure();
      const active = toggleLayer(store, layer);
      if (active) toast(`${LAYER_META[layer].label} on`, { iconName: LAYER_META[layer].icon, duration: 1400 });
    });
  }
  slider.addEventListener('input', () => {
    const sel = store.get().mixer.selected;
    audio.ensure();
    slider.style.setProperty('--pct', `${slider.value}%`);
    setLayerVolume(store, sel, Number(slider.value) / 100);
  });

  store.on('mixer', render);

  return { render };
}
