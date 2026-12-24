/**
 * @param {HTMLInputElement | HTMLTextAreaElement} field
 * @param {HTMLElement | null} resetEl
 * @param {number | string} defaultValue
 * @param {() => void} [onUpdate]
 */
export const setupResettableField = (
  field,
  resetEl,
  defaultValue,
  onUpdate = () => {},
) => {
  const update = () => {
    if (resetEl instanceof HTMLButtonElement) {
      resetEl.disabled =
        field instanceof HTMLInputElement
          ? Number(field.value) == Number(defaultValue)
          : field.value == defaultValue;
    }
  };

  field.addEventListener("input", update);
  field.addEventListener("input", onUpdate);
  update();

  resetEl?.addEventListener("click", () => {
    field.value = String(defaultValue);
    update();
    onUpdate();
  });
};
