document.addEventListener("DOMContentLoaded", () => {
  const rssLinkContainer = document.getElementById("rss-link-container");
  const rssLinkToggle = document.getElementById("rss-link-toggle");
  const rssLinkCopy = document.getElementById("rss-link-copy");
  const bookmarkLinkCopy = document.getElementById("bookmark-link-copy");

  if (
    rssLinkContainer instanceof HTMLParagraphElement &&
    rssLinkToggle instanceof HTMLButtonElement
  ) {
    rssLinkToggle.addEventListener("click", () => {
      const isRevealed = !rssLinkContainer.hidden;
      rssLinkContainer.hidden = isRevealed;
      rssLinkToggle.textContent = isRevealed
        ? "Reveal RSS link"
        : "Hide RSS link";
      rssLinkToggle.setAttribute("aria-expanded", String(!isRevealed));
    });
  }

  if (rssLinkCopy instanceof HTMLButtonElement) {
    rssLinkCopy.addEventListener("click", async () => {
      const rssUrl = rssLinkCopy.dataset.rssUrl;
      if (!rssUrl) {
        return;
      }

      try {
        await navigator.clipboard.writeText(rssUrl);
        rssLinkCopy.textContent = "Copied!";
        window.setTimeout(() => {
          rssLinkCopy.textContent = "Copy RSS link";
        }, 2000);
      } catch {
        rssLinkCopy.textContent = "Could not copy";
        window.setTimeout(() => {
          rssLinkCopy.textContent = "Copy RSS link";
        }, 2000);
      }
    });
  }

  if (bookmarkLinkCopy instanceof HTMLButtonElement) {
    bookmarkLinkCopy.addEventListener("click", async () => {
      const bookmarkUrl = bookmarkLinkCopy.dataset.bookmarkUrl;
      if (!bookmarkUrl) {
        return;
      }

      try {
        await navigator.clipboard.writeText(bookmarkUrl);
        bookmarkLinkCopy.textContent = "Copied!";
        window.setTimeout(() => {
          bookmarkLinkCopy.textContent = "Copy bookmark link";
        }, 2000);
      } catch {
        bookmarkLinkCopy.textContent = "Could not copy";
        window.setTimeout(() => {
          bookmarkLinkCopy.textContent = "Copy bookmark link";
        }, 2000);
      }
    });
  }

  const form = document.getElementById("message-form");
  const errorEl = document.getElementById("message-error");
  const successEl = document.getElementById("message-success");

  if (
    !(form instanceof HTMLFormElement) ||
    !(errorEl instanceof HTMLElement) ||
    !(successEl instanceof HTMLElement)
  ) {
    return;
  }

  const pathname = window.location.pathname;
  const handle = pathname.split("/").filter(Boolean)[1];

  if (!handle) {
    return;
  }

  const deleteConfirmationTimers = new WeakMap();

  const mainEl = document.querySelector("main");
  if (mainEl instanceof HTMLElement && mainEl.dataset.isOwner === "true") {
    mainEl.addEventListener("click", async (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const deleteButton = target.closest("button.delete-button");
      if (!(deleteButton instanceof HTMLButtonElement)) {
        return;
      }

      const messageId = deleteButton.dataset.message;
      const messageEl = deleteButton.closest("section.message");
      if (!messageId || !messageEl) {
        return;
      }

      const confirmationTimer = deleteConfirmationTimers.get(deleteButton);
      if (confirmationTimer === undefined) {
        deleteButton.textContent = "Really delete?";
        deleteConfirmationTimers.set(
          deleteButton,
          window.setTimeout(() => {
            deleteButton.textContent = "No?";
            deleteConfirmationTimers.set(
              deleteButton,
              window.setTimeout(() => {
                deleteButton.textContent = "Delete";
                deleteConfirmationTimers.delete(deleteButton);
              }, 2000),
            );
          }, 3000),
        );

        return;
      }

      window.clearTimeout(confirmationTimer);
      deleteConfirmationTimers.delete(deleteButton);
      errorEl.hidden = true;
      deleteButton.disabled = true;
      deleteButton.textContent = "Deleting...";

      try {
        const response = await fetch(
          `/api/messages/${encodeURIComponent(handle)}?id=${encodeURIComponent(messageId)}`,
          { method: "DELETE" },
        );

        const responseBody = await response.json().catch(() => ({}));

        if (!response.ok) {
          errorEl.textContent =
            responseBody.error ?? "Could not delete message. Try again.";
          errorEl.hidden = false;
          deleteButton.disabled = false;
          deleteButton.textContent = "Delete";
          return;
        }

        messageEl.remove();
      } catch {
        errorEl.textContent = "Network error. Please try again.";
        errorEl.hidden = false;
        deleteButton.disabled = false;
        deleteButton.textContent = "Delete";
      }
    });
  }

  const includeImageInput = document.getElementById("message-image");
  const fileInput = document.getElementById("message-file");

  if (includeImageInput instanceof HTMLInputElement && fileInput) {
    includeImageInput.addEventListener("change", () => {
      fileInput.hidden = !includeImageInput.checked;
    });
  }

  const privateInput = document.getElementById("message-private");
  const privateNotice = document.getElementById("message-private-notice");

  if (privateInput instanceof HTMLInputElement && privateNotice) {
    privateInput.addEventListener("change", () => {
      privateNotice.hidden = !privateInput.checked;
    });
  }

  const refreshMessages = async () => {
    try {
      const response = await fetch(window.location.href, {
        cache: "no-store",
      });

      if (!response.ok) {
        return;
      }

      const pageHtml = await response.text();
      const newDocument = new DOMParser().parseFromString(
        pageHtml,
        "text/html",
      );

      const parent = document.querySelector("main");
      if (!parent) {
        return;
      }

      parent.querySelectorAll("section.message").forEach((s) => s.remove());

      const newMessages = newDocument.querySelectorAll("section.message");
      const mainEl = document.getElementsByTagName("main")[0];
      if (!mainEl) {
        return;
      }

      mainEl.append(...newMessages);
    } catch {}
  };

  form.reset();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const formData = new FormData(form);

    if (
      includeImageInput instanceof HTMLInputElement &&
      !includeImageInput.checked
    ) {
      formData.delete("file");
    }

    try {
      const response = await fetch(
        `/api/messages/${encodeURIComponent(handle)}`,
        {
          method: "POST",
          body: formData,
        },
      );

      const responseBody = await response.json().catch(() => ({}));

      if (!response.ok) {
        errorEl.textContent =
          responseBody.error ?? "Could not send message. Try again.";
        errorEl.hidden = false;
        return;
      }

      form.reset();
      if (fileInput && privateNotice) {
        fileInput.hidden = true;
        privateNotice.hidden = true;
      }

      await refreshMessages();

      successEl.hidden = false;
      setTimeout(() => {
        successEl.hidden = true;
      }, 3000);
    } catch {
      errorEl.textContent = "Network error. Please try again.";
      errorEl.hidden = false;
    }
  });
});
