import { themeDefaults, themeStringDefaults, themeToCss } from "./theme.js";
import { setupResettableField } from "./theme-controls.js";

document.addEventListener("DOMContentLoaded", () => {
  const themeStyle = document.createElement("style");
  document.head.append(themeStyle);

  const updateThemeStyle = () => {
    /** @type {Object<string, number | string>} */
    const theme = {};

    for (const name of Object.keys(themeDefaults)) {
      const input = document.querySelector(
        `input[type="range"][name="${name}"]`,
      );

      if (input instanceof HTMLInputElement) {
        theme[name] = Number(input.value);
      }
    }

    for (const name of Object.keys(themeStringDefaults)) {
      const field = document.querySelector(`textarea[name="${name}"]`);
      if (field instanceof HTMLTextAreaElement) {
        theme[name] = field.value;
      }
    }

    themeStyle.textContent = themeToCss(theme);
  };

  updateThemeStyle();

  document.querySelectorAll("input").forEach((el) => {
    if (!(el instanceof HTMLInputElement)) {
      return;
    }

    if (el.type != "range") {
      return;
    }

    const id = el.id;
    const name = el.name;
    const defaultValue = themeDefaults[name];
    const resetEl = document.getElementById(`${id}-default`);

    const valueEl = document.getElementById(`${id}-value`);

    if (valueEl instanceof HTMLInputElement) {
      valueEl.addEventListener("input", () => {
        valueEl.value = String(
          Math.min(
            Math.max(Number(valueEl.value), Number(el.min)),
            Number(el.max),
          ),
        );

        el.value = valueEl.value;
        el.dispatchEvent(new Event("input"));
      });
    }

    const update = () => {
      if (valueEl instanceof HTMLInputElement) {
        valueEl.value = el.value;
      }
    };

    const updateColorPreview = () => {
      const idMatch = id.match(/^(.+)-([rgb])$/);
      const nameMatch = name.match(/^(.+)[RGB]$/);
      if (!idMatch || !nameMatch) {
        return;
      }

      const kebabName = idMatch[1];

      const [r, g, b] = ["r", "g", "b"].map((c) => {
        const el = document.getElementById(`${kebabName}-${c}`);
        if (el instanceof HTMLInputElement) {
          return el.value;
        }

        return 0;
      });

      const previewEl = document.getElementById(`color-${kebabName}-preview`);
      if (previewEl) {
        previewEl.style.backgroundColor = `rgb(${r}, ${g}, ${b})`;
      }
    };

    el.addEventListener("input", updateColorPreview);
    updateColorPreview();

    setupResettableField(el, resetEl, defaultValue, () => {
      update();
      updateThemeStyle();
      updateColorPreview();
    });
  });

  document.querySelectorAll("textarea").forEach((el) => {
    if (!(el instanceof HTMLTextAreaElement)) {
      return;
    }

    const id = el.id;
    const name = el.name;
    const defaultValue = themeStringDefaults[name];
    const resetEl = document.getElementById(`${id}-default`);

    if (defaultValue == null) {
      return;
    }

    setupResettableField(el, resetEl, defaultValue, updateThemeStyle);
  });

  const badWordsList = document.getElementById("bad-words-list");
  const badWordAddButton = document.getElementById("bad-word-add");

  if (badWordsList instanceof HTMLElement) {
    badWordsList.addEventListener("click", (event) => {
      const target = event.target;
      if (
        target instanceof HTMLButtonElement &&
        target.classList.contains("bad-word-remove")
      ) {
        target.closest(".bad-word-row")?.remove();
      }
    });
  }

  if (
    badWordsList instanceof HTMLElement &&
    badWordAddButton instanceof HTMLButtonElement
  ) {
    badWordAddButton.addEventListener("click", () => {
      const row = document.createElement("div");
      row.className = "manage-row bad-word-row";

      const input = document.createElement("input");
      input.type = "text";
      input.className = "bad-word-input";
      input.autocomplete = "off";
      input.placeholder = "Some scary bad word";

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "bad-word-remove";
      removeButton.textContent = "-";

      row.append(input, removeButton);
      badWordsList.append(row);
      input.focus();
    });
  }

  const saveButton = document.getElementById("save-button");
  const saveStatus = document.getElementById("save-status");
  const mainEl = document.querySelector("main");
  const handle = mainEl instanceof HTMLElement ? mainEl.dataset.handle : null;

  if (
    saveButton instanceof HTMLButtonElement &&
    saveStatus instanceof HTMLElement &&
    handle
  ) {
    saveButton.addEventListener("click", async () => {
      /** @type {Object<string, number | string>} */
      const theme = {};

      for (const [key, defaultValue] of Object.entries(themeDefaults)) {
        const el = document.querySelector(`input[type="range"][name="${key}"]`);
        if (!(el instanceof HTMLInputElement)) {
          continue;
        }

        const value = Number(el.value);
        if (value !== defaultValue) {
          theme[key] = value;
        }
      }

      for (const [key, defaultValue] of Object.entries(themeStringDefaults)) {
        const el = document.querySelector(`textarea[name="${key}"]`);
        if (!(el instanceof HTMLTextAreaElement)) {
          continue;
        }

        el.value = el.value.trim();
        if (key === "link") {
          el.value = el.value.replace(/^https?:\/\//i, "");
        }

        if (el.value !== defaultValue) {
          theme[key] = el.value;
        }
      }

      const badWords = Array.from(
        document.querySelectorAll("#bad-words-list .bad-word-input"),
      )
        .filter((el) => el instanceof HTMLInputElement)
        .map((el) => el.value.trim())
        .filter(Boolean);

      saveButton.disabled = true;
      saveStatus.textContent = "";

      try {
        const response = await fetch(
          `/api/guestbook/${encodeURIComponent(handle)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ theme, badWords }),
          },
        );

        saveStatus.textContent = response.ok ? "Saved" : "Error";
      } catch {
        saveStatus.textContent = "Error";
      } finally {
        saveButton.disabled = false;
      }
    });
  }
});
