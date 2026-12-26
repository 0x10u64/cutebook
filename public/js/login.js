document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("login-form");
  const handleInput = document.getElementById("login-handle");
  const passwordInput = document.getElementById("login-password");
  const errorEl = document.getElementById("login-error");

  if (
    !(form instanceof HTMLFormElement) ||
    !(handleInput instanceof HTMLInputElement) ||
    !(passwordInput instanceof HTMLInputElement) ||
    !(errorEl instanceof HTMLElement)
  ) {
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const submitButton = form.querySelector('button[type="submit"]');
    if (submitButton instanceof HTMLButtonElement) {
      submitButton.disabled = true;
    }

    try {
      const response = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: handleInput.value.trim(),
          password: passwordInput.value,
        }),
      });

      const responseBody = await response.json().catch(() => ({}));
      if (!response.ok) {
        errorEl.textContent =
          responseBody.error ??
          "Could not log in. Check your details and try again.";
        errorEl.hidden = false;
        return;
      }

      const urlHandle = handleInput.value.trim();
      window.location.replace(`/b/${encodeURIComponent(urlHandle)}`);
    } catch {
      errorEl.textContent = "Network error. Please try again.";
      errorEl.hidden = false;
    } finally {
      if (submitButton instanceof HTMLButtonElement) {
        submitButton.disabled = false;
      }
    }
  });
});
