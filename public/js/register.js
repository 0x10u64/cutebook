document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("register-form");
  const errorEl = document.getElementById("register-error");
  const handleInput = document.getElementById("register-handle");
  const passwordInput = document.getElementById("register-password");
  const confirmInput = document.getElementById("register-password-confirm");

  if (
    !(form instanceof HTMLFormElement) ||
    !(errorEl instanceof HTMLElement) ||
    !(handleInput instanceof HTMLInputElement) ||
    !(passwordInput instanceof HTMLInputElement) ||
    !(confirmInput instanceof HTMLInputElement)
  ) {
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const handle = handleInput.value;
    const password = passwordInput.value;
    const passwordConfirmation = confirmInput.value;

    if (password !== passwordConfirmation) {
      errorEl.hidden = false;
      errorEl.textContent = "Passwords do not match";
      return;
    }

    try {
      const registerPesponse = await fetch(
        `/api/guestbook/${encodeURIComponent(handle)}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${password}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );

      const registerResponseBody = await registerPesponse
        .json()
        .catch(() => ({}));

      if (!registerPesponse.ok) {
        errorEl.hidden = false;
        errorEl.textContent =
          registerResponseBody.error ??
          "Could not register this guestbook. Try again.";
        return;
      }

      const sessionResponse = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: handle, password }),
      });

      const sessionBody = await sessionResponse.json().catch(() => ({}));

      if (!sessionResponse.ok) {
        errorEl.hidden = false;
        errorEl.textContent =
          sessionBody.error ?? "Could not create session. Try again.";
        return;
      }

      const urlHandle = handleInput.value.trim();
      window.location.replace(`/b/${encodeURIComponent(urlHandle)}`);
    } catch {
      errorEl.hidden = false;
      errorEl.textContent = "Network error. Please try again.";
    }
  });
});
