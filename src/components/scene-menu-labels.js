const LABELS = {
  'ru-RU': {
    back: 'Назад',
    group: 'Управление показом',
    open: 'Открыть меню',
    collapse: 'Свернуть меню',
    full: 'На весь экран',
    shrink: 'Выйти из полноэкранного режима',
    play: 'Начать представление',
    pause: 'Пауза',
    resume: 'Продолжить',
    replay: 'С начала',
    soundOn: 'Выключить звук',
    soundOff: 'Включить звук',
    exit: 'Выйти из тура',
    time: 'Время суток',
    lights: {
      auto: 'Авто',
      dawn: 'Рассвет',
      day: 'День',
      dusk: 'Закат',
      night: 'Ночь',
    },
    language: 'Язык',
    auto: 'Автоматически',
    close: 'Закрыть',
  },
  'en-US': {
    back: 'Back',
    group: 'Show controls',
    open: 'Open menu',
    collapse: 'Collapse menu',
    full: 'Full screen',
    shrink: 'Exit full screen',
    play: 'Start the show',
    pause: 'Pause',
    resume: 'Resume',
    replay: 'Replay',
    soundOn: 'Mute',
    soundOff: 'Unmute',
    exit: 'Exit tour',
    time: 'Time of day',
    lights: {
      auto: 'Auto',
      dawn: 'Dawn',
      day: 'Day',
      dusk: 'Sunset',
      night: 'Night',
    },
    language: 'Language',
    auto: 'Automatic',
    close: 'Close',
  },
  'es-AR': {
    back: 'Volver',
    group: 'Controles de la función',
    open: 'Abrir menú',
    collapse: 'Cerrar menú',
    full: 'Pantalla completa',
    shrink: 'Salir de pantalla completa',
    play: 'Comenzar la función',
    pause: 'Pausar',
    resume: 'Continuar',
    replay: 'Reiniciar',
    soundOn: 'Silenciar',
    soundOff: 'Activar sonido',
    exit: 'Salir del recorrido',
    time: 'Momento del día',
    lights: {
      auto: 'Automático',
      dawn: 'Amanecer',
      day: 'Día',
      dusk: 'Atardecer',
      night: 'Noche',
    },
    language: 'Idioma',
    auto: 'Automático',
    close: 'Cerrar',
  },
};

const LANGUAGES = {
  'en-US': 'English',
  'es-AR': 'Español',
  'ru-RU': 'Русский',
};

/**
 * Ready-to-use labels. Hosts can replace labels and supply their own language options.
 * @param {string} locale
 */
export function sceneMenuLabels(locale) {
  let words = LABELS[locale] ?? LABELS['en-US'];
  return {
    ...words,
    locale,
    languages: {
      auto: words.auto,
      ...LANGUAGES,
    },
  };
}
