// Shared metadata for themes, sound layers and timer modes.
export const THEME_META = {
  cozy: { label: 'Cozy', icon: 'flame', preset: 'fire', color: '#171210', tagline: 'Warm firelight and a crackling hearth' },
  rainy: { label: 'Rainy', icon: 'cloud-rain', preset: 'rain', color: '#0e141b', tagline: 'Soft rain against the window' },
  forest: { label: 'Forest', icon: 'trees', preset: 'birds', color: '#0b1711', tagline: 'Birdsong between the pines' },
  minimal: { label: 'Minimal', icon: 'circle', preset: null, color: '#f7f6f2', tagline: 'Nothing but the clock' },
};

export const LAYER_META = {
  rain: { label: 'Rain', icon: 'cloud-rain' },
  thunder: { label: 'Thunder', icon: 'zap' },
  fire: { label: 'Fireplace', icon: 'flame' },
  wind: { label: 'Wind', icon: 'wind' },
  birds: { label: 'Birds', icon: 'bird' },
  stream: { label: 'Stream', icon: 'waves' },
  brown: { label: 'Deep focus', icon: 'moon' },
};

export const LAYERS = Object.keys(LAYER_META);

export const MODE_META = {
  focus: { label: 'Focus' },
  shortBreak: { label: 'Short break' },
  longBreak: { label: 'Long break' },
};

export const DEFAULT_LAYER_VOLUME = 0.6;
