document.addEventListener("DOMContentLoaded", () => {
  const logOutButton = document.getElementById("log-out");
  if (logOutButton) {
    let disabled = false;

    logOutButton.addEventListener("click", async (ev) => {
      ev.preventDefault();

      if (disabled) {
        return;
      }

      disabled = true;

      try {
        const response = await fetch("/api/sessions", {
          method: "DELETE",
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error);
        }

        window.location.reload();
      } catch (err) {
        if (err instanceof Error) {
          disabled = false;
          alert(`Failed to log out${err.message ? `: ${err.message}` : ""}`);
        }
      }
    });
  }
});
