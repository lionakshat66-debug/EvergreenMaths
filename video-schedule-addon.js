
/* EVERGREEN MATHS — scheduling UI add-on
   Load AFTER study.js. It leaves the existing uploader/player intact. */
(() => {
  const API = "https://bzcoxyahntzsyarazzld.supabase.co/functions/v1/smart-service";
  const API_KEY = "sb_publishable_P8cW5nhnDvralSiCgqjEoQ_83gGhn6B";
  const originalFetch = window.fetch.bind(window);
  let adminCode = "";
  let selectedSchedule = "24h";

  window.fetch = async (input, init = {}) => {
    try {
      const url = typeof input === "string" ? input : input.url;
      if (url === API && init.body && typeof init.body === "string") {
        const payload = JSON.parse(init.body);
        const headers = new Headers(init.headers || {});
        const code = headers.get("x-admin-code");
        if (code) adminCode = code;

        if (payload.action === "publish-chunked-video") {
          const now = new Date();
          payload.availableFrom = now.toISOString();

          if (selectedSchedule !== "permanent") {
            const hours = ({
              "1h": 1,
              "5h": 5,
              "24h": 24,
              "48h": 48,
              "7d": 168
            })[selectedSchedule];

            if (hours) {
              payload.expiresAt = new Date(
                now.getTime() + hours * 3600000
              ).toISOString();
            }
          } else {
            payload.expiresAt = null;
          }

          init = { ...init, body: JSON.stringify(payload) };
        }
      }
    } catch (_) {}

    return originalFetch(input, init);
  };

  function addScheduleControl() {
    const form = document.getElementById("emUploadForm");
    if (!form || document.getElementById("emVideoSchedule")) return;

    const wrap = document.createElement("div");
    wrap.className = "em-field";
    wrap.id = "emVideoScheduleWrap";

    wrap.innerHTML = `
      <label for="emVideoSchedule">Video availability</label>
      <select id="emVideoSchedule">
        <option value="1h">1 hour</option>
        <option value="5h">5 hours</option>
        <option value="24h" selected>24 hours</option>
        <option value="48h">48 hours</option>
        <option value="7d">7 days</option>
        <option value="permanent">Permanent</option>
      </select>
      <small>Notes and DPP PDFs remain permanent.</small>
    `;

    const typeField = document
      .getElementById("emContentType")
      ?.closest(".em-field");

    (typeField?.parentElement || form)
      .insertAdjacentElement("afterend", wrap);

    const select = document.getElementById("emVideoSchedule");

    select.addEventListener("change", () => {
      selectedSchedule = select.value;
    });

    document
      .getElementById("emContentType")
      ?.addEventListener("change", () => {
        wrap.style.display =
          document.getElementById("emContentType").value === "video"
            ? "flex"
            : "none";
      });

    wrap.style.display =
      document.getElementById("emContentType")?.value === "video"
        ? "flex"
        : "none";
  }

  async function getStatus(lessonId) {
    const response = await originalFetch(API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: API_KEY
      },
      body: JSON.stringify({
        action: "video-status",
        lessonId
      })
    });

    if (!response.ok) return null;
    return response.json();
  }

  function formatRemaining(ms) {
    if (ms <= 0) return "Expired";

    const total = Math.floor(ms / 1000);
    const d = Math.floor(total / 86400);
    const h = Math.floor(total % 86400 / 3600);
    const m = Math.floor(total % 3600 / 60);
    const s = total % 60;

    return d
      ? `${d}d ${h}h remaining`
      : `${h}h ${m}m ${s}s remaining`;
  }

  async function decorateLesson(button) {
    if (button.dataset.expiryChecked) return;
    button.dataset.expiryChecked = "1";

    const id = button.dataset.videoId;
    if (!id) return;

    const status = await getStatus(id);
    if (!status) return;

    const card = button.closest(".resource-card");
    if (!card) return;

    let note = card.querySelector(".em-expiry-note");

    if (!note) {
      note = document.createElement("small");
      note.className = "em-expiry-note";
      card.querySelector(".resource-info")?.appendChild(note);
    }

    const start = status.availableFrom
      ? Date.parse(status.availableFrom)
      : 0;

    const expiry = status.expiresAt
      ? Date.parse(status.expiresAt)
      : null;

    const serverOffset =
      Date.parse(status.serverNow) - Date.now();

    const tick = () => {
      const now = Date.now() + serverOffset;

      if (start > now) {
        note.textContent =
          `Available in ${formatRemaining(start - now)}`;
        button.disabled = true;
      } else if (expiry !== null) {
        const left = expiry - now;
        note.textContent = formatRemaining(left);

        if (left <= 0) {
          button.disabled = true;
          button.textContent = "Expired";
        }
      } else {
        note.textContent = "Available permanently";
      }
    };

    tick();

    if (expiry !== null || start > Date.now()) {
      setInterval(tick, 1000);
    }
  }

  let storageLoading = false;
  let lastStorageRefresh = 0;

  async function refreshStorageMeter() {
    const manager = document.getElementById("evergreenManager");

    if (
      !manager ||
      !adminCode ||
      storageLoading ||
      Date.now() - lastStorageRefresh < 30000
    ) return;

    storageLoading = true;
    lastStorageRefresh = Date.now();

    let panel = document.getElementById("emStorageMeter");

    if (!panel) {
      panel = document.createElement("div");
      panel.className = "em-card";
      panel.id = "emStorageMeter";

      panel.innerHTML = `
        <h3>Storage usage</h3>
        <div class="em-storage-text">Checking storage…</div>
        <div class="em-progress"><span></span></div>
      `;

      manager.insertBefore(panel, manager.firstChild);
    }

    try {
      const response = await originalFetch(API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: API_KEY,
          "x-admin-code": adminCode
        },
        body: JSON.stringify({
          action: "get-storage-usage"
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Could not read storage usage."
        );
      }

      const mb = (data.usedBytes / 1048576).toFixed(1);
      const quota = (data.quotaBytes / 1073741824).toFixed(0);

      panel.querySelector(".em-storage-text").textContent =
        `${mb} MB used of ${quota} GB (${data.percent.toFixed(1)}%)`;

      panel.querySelector(".em-progress span").style.width =
        `${data.percent}%`;

      if (data.percent >= 90) {
        panel.querySelector(".em-storage-text").textContent +=
          " — Storage almost full.";
      } else if (data.percent >= 80) {
        panel.querySelector(".em-storage-text").textContent +=
          " — Storage usage is high.";
      }
    } catch (error) {
      panel.querySelector(".em-storage-text").textContent =
        error.message;
    } finally {
      storageLoading = false;
    }
  }

  const observer = new MutationObserver(() => {
    addScheduleControl();

    document
      .querySelectorAll("[data-video-id]")
      .forEach(decorateLesson);

    refreshStorageMeter();
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  addScheduleControl();
})();

