/** @type {Object<string, string>} */
export const themeStringDefaults = {
  fontFamily: "sans-serif",
  description: "",
  link: "",
};

/** @type {Object<string, boolean>} */
export const themeBooleanDefaults = {
  repeatBackground: false,
};

/** @type {Object<string, number>} */
export const themeDefaults = {
  padding: 8,
  borderRadius: 0,
  borderWidth: 2,
  shadowX: 16,
  shadowY: 16,
  backgroundSizeX: 64,
  backgroundSizeY: 64,
  textR: 0,
  textG: 0,
  textB: 0,
  borderR: 0,
  borderG: 0,
  borderB: 0,
  titleTextR: 0,
  titleTextG: 0,
  titleTextB: 0,
  titleBackgroundR: 255,
  titleBackgroundG: 255,
  titleBackgroundB: 255,
  cardBackgroundR: 255,
  cardBackgroundG: 255,
  cardBackgroundB: 255,
  shadowR: 0,
  shadowG: 0,
  shadowB: 0,
  backgroundR: 255,
  backgroundG: 255,
  backgroundB: 255,
};

/**
 * @param {Object<string, number | string | boolean>} theme
 */
export const themeToCss = (theme = {}) => {
  /**
   * @param {string} name
   */
  const value = (name) => {
    const number = Number(theme[name] ?? themeDefaults[name]);
    return Number.isFinite(number) ? number : themeDefaults[name];
  };

  /**
   * @param {string} name
   */
  const string = (name) => {
    const str = String(theme[name] ?? themeStringDefaults[name] ?? "");
    return str.trim();
  };

  /**
   * @param {string} name
   */
  const color = (name) => {
    const channels = ["R", "G", "B"].map((channel) =>
      Math.round(Math.min(255, Math.max(0, value(`${name}${channel}`)))),
    );
    return `rgb(${channels.join(", ")})`;
  };

  const backgroundImage = string("backgroundImage");
  const backgroundRepeat =
    theme.repeatBackground === true ||
    (theme.repeatBackground == null && themeBooleanDefaults.repeatBackground);

  return `
    section > .title { padding: ${value("padding")}px; }
    section > .content { padding: ${value("padding")}px; }
    section > .title {
      border-top-left-radius: ${value("borderRadius")}px;
      border-top-right-radius: ${value("borderRadius")}px;
    }
    section > .content {
      border-bottom-left-radius: ${value("borderRadius")}px;
      border-bottom-right-radius: ${value("borderRadius")}px;
    }
    button,
    input,
    textarea { border-radius: ${value("borderRadius")}px; }
    section > .title { border-width: ${value("borderWidth")}px; }
    section > .content { border-width: ${value("borderWidth")}px; }
    section > * {
      box-shadow: ${value("shadowX")}px ${value("shadowY")}px 0 ${color("shadow")};
    }
    body { color: ${color("text")}; }
    section > .title {
      color: ${color("titleText")};
      background: ${color("titleBackground")};
    }
    section > .title { border-color: ${color("border")}; }
    section > .content { border-color: ${color("border")}; }
    section > .content { background: ${color("cardBackground")}; }
    body { background-color: ${color("background")}; }
    body,
    button,
    input,
    textarea { font-family: ${string("fontFamily")}; }
    body {
      background-image: ${backgroundImage ? `url("/user_image/${encodeURIComponent(backgroundImage)}")` : "none"};
      background-size: ${backgroundRepeat ? `${value("backgroundSizeX")}px ${value("backgroundSizeY")}px` : "100% 100%"};
      background-repeat: ${backgroundRepeat ? "repeat" : "no-repeat"};
    }
  `;
};
