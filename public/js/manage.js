import {
  themeDefaults,
  themeStringDefaults,
  themeBooleanDefaults,
  themeToCss,
} from "./theme.js";
import { setupResettableField } from "./theme-controls.js";

document.addEventListener("DOMContentLoaded", () => {
  const themeStyle = document.createElement("style");
  document.head.append(themeStyle);

  /** @type {Map<string, string>} */
  const imagePreviewUrls = new Map();

  const updateThemeStyle = () => {
    /** @type {Object<string, number | string | boolean>} */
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

    for (const name of Object.keys(themeBooleanDefaults)) {
      const input = document.querySelector(
        `input[type="checkbox"][name="${name}"]`,
      );

      if (input instanceof HTMLInputElement) {
        theme[name] = input.checked;
      }
    }

    const backgroundImageInput = document.querySelector(
      'input[type="file"][data-image-setting="backgroundImage"]',
    );

    const backgroundImageRow =
      backgroundImageInput instanceof HTMLInputElement
        ? backgroundImageInput.closest(".image-manage-row")
        : null;
    const previewUrl = imagePreviewUrls.get("backgroundImage");
    const savedBackgroundImage =
      backgroundImageRow instanceof HTMLElement
        ? backgroundImageRow.dataset.imageValue
        : "";

    if (!previewUrl && savedBackgroundImage) {
      theme.backgroundImage = savedBackgroundImage;
    }

    themeStyle.textContent = `${themeToCss(theme)}${
      previewUrl ? `\nbody { background-image: url("${previewUrl}"); }` : ""
    }`;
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

  document
    .querySelectorAll('input[type="checkbox"][data-default-checked]')
    .forEach((el) => {
      if (!(el instanceof HTMLInputElement)) {
        return;
      }

      const defaultChecked = el.dataset.defaultChecked === "true";
      const resetEl = document.getElementById(`${el.id}-default`);
      const updateResetButton = () => {
        if (resetEl instanceof HTMLButtonElement) {
          resetEl.disabled = el.checked === defaultChecked;
        }
      };

      el.addEventListener("change", () => {
        updateResetButton();
        updateThemeStyle();
      });

      resetEl?.addEventListener("click", () => {
        el.checked = defaultChecked;
        updateResetButton();
        updateThemeStyle();
      });

      updateResetButton();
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

  const imageInputs = Array.from(
    document.querySelectorAll('input[type="file"][data-image-setting]'),
  ).filter((el) => el instanceof HTMLInputElement);

  for (const input of imageInputs) {
    const setting = input.dataset.imageSetting;
    const row = input.closest(".image-manage-row");
    const preview = setting
      ? document.getElementById(`${input.id}-preview`)
      : null;
    const resetButton = document.getElementById(`${input.id}-default`);
    if (
      !setting ||
      !(row instanceof HTMLElement) ||
      !(preview instanceof HTMLImageElement)
    ) {
      continue;
    }

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }

      if (
        !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
          file.type,
        ) ||
        file.size > 16 * 1024 * 1024
      ) {
        input.value = "";
        return;
      }

      if (resetButton instanceof HTMLButtonElement) {
        resetButton.disabled = false;
      }
      const previousObjectUrl = imagePreviewUrls.get(setting);
      if (previousObjectUrl) {
        URL.revokeObjectURL(previousObjectUrl);
      }
      const previewObjectUrl = URL.createObjectURL(file);
      imagePreviewUrls.set(setting, previewObjectUrl);
      preview.src = previewObjectUrl;
      preview.hidden = false;
      updateThemeStyle();
    });

    resetButton?.addEventListener("click", () => {
      input.value = "";
      row.dataset.imageValue = "";
      preview.removeAttribute("src");
      preview.hidden = true;

      const previewObjectUrl = imagePreviewUrls.get(setting);
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        imagePreviewUrls.delete(setting);
      }

      updateThemeStyle();

      if (resetButton instanceof HTMLButtonElement) {
        resetButton.disabled = true;
      }
    });

    if (resetButton instanceof HTMLButtonElement) {
      resetButton.disabled = !row.dataset.imageValue;
    }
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
      /** @type {Object<string, number | string | boolean>} */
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

      for (const [key, defaultValue] of Object.entries(themeBooleanDefaults)) {
        const el = document.querySelector(
          `input[type="checkbox"][name="${key}"]`,
        );

        if (!(el instanceof HTMLInputElement)) {
          continue;
        }

        if (el.checked !== defaultValue) {
          theme[key] = el.checked;
        }
      }

      const clearImages = [];
      for (const input of imageInputs) {
        const setting = input.dataset.imageSetting;
        const row = input.closest(".image-manage-row");

        if (!setting || !(row instanceof HTMLElement)) {
          continue;
        }

        const value = row.dataset.imageValue ?? "";
        theme[setting] = value;

        if (!input.files?.[0] && !value) {
          clearImages.push(setting);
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
        const formData = new FormData();
        formData.set("theme", JSON.stringify(theme));
        formData.set("badWords", JSON.stringify(badWords));
        formData.set("clearImages", JSON.stringify(clearImages));

        for (const input of imageInputs) {
          const file = input.files?.[0];
          const setting = input.dataset.imageSetting;

          if (file && setting) {
            formData.set(`image:${setting}`, file);
          }
        }

        const response = await fetch(
          `/api/guestbook/${encodeURIComponent(handle)}`,
          {
            method: "PUT",
            body: formData,
          },
        );

        saveStatus.textContent = response.ok ? "Saved" : "Error";
        if (response.ok) {
          const data = await response.json();
          for (const input of imageInputs) {
            const setting = input.dataset.imageSetting;
            const row = input.closest(".image-manage-row");
            const preview = setting
              ? document.getElementById(`${input.id}-preview`)
              : null;

            if (
              !setting ||
              !(row instanceof HTMLElement) ||
              !(preview instanceof HTMLImageElement)
            ) {
              continue;
            }

            const value = String(data.guestbook?.theme?.[setting] ?? "");
            row.dataset.imageValue = value;

            if (value) {
              preview.src = `/user_image/${encodeURIComponent(value)}`;
              preview.hidden = false;
            } else {
              preview.removeAttribute("src");
              preview.hidden = true;
            }

            input.value = "";

            const previewObjectUrl = imagePreviewUrls.get(setting);
            if (previewObjectUrl) {
              URL.revokeObjectURL(previewObjectUrl);
              imagePreviewUrls.delete(setting);
            }

            const resetButton = document.getElementById(`${input.id}-default`);
            if (resetButton instanceof HTMLButtonElement) {
              resetButton.disabled = !value;
            }
          }

          updateThemeStyle();
        }
      } catch {
        saveStatus.textContent = "Error";
      } finally {
        saveButton.disabled = false;
      }
    });
  }
});
