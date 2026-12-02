(() => {
  const SUPABASE_URL = "https://bzcoxyahntzsyarazzld.supabase.co";
  const EDGE_URL = `${SUPABASE_URL}/functions/v1/smart-service`;
  const params = new URLSearchParams(location.search);
  const lessonId = params.get("lesson");
  const video = document.getElementById("lecture");
  const status = document.getElementById("status");
  const title = document.getElementById("title");

  if (!lessonId || !/^[0-9a-f-]{36}$/i.test(lessonId)) {
    title.textContent = "Lecture unavailable";
    status.textContent = "The lesson link is invalid.";
    return;
  }

  // Native HTML5 controls handle seeking and issue Range requests automatically.
  video.src = `${EDGE_URL}?lessonId=${encodeURIComponent(lessonId)}`;
  video.addEventListener("loadedmetadata", () => {
    status.textContent = "";
    title.textContent = "EVERGREEN MATHS Lecture";
  });
  video.addEventListener("error", () => {
    status.textContent = "This lecture could not be loaded. Please refresh and try again.";
  });
  video.addEventListener("waiting", () => {
    status.textContent = "Loading video…";
  });
  video.addEventListener("playing", () => {
    status.textContent = "";
  });
})();