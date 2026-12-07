
/* ==========================================
   EVERGREEN MATHS — STUDY PLATFORM
   Supabase + secure code-only admin
========================================== */

const SUPABASE_URL = "https://bzcoxyahntzsyarazzld.supabase.co";
const SUPABASE_KEY = "sb_publishable_P8cW5nhnDvralSiCgqjEoQ_83gGhn6B";
const EDGE_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/smart-service`;
const BUCKET_NAME = "study";
const MAX_FILE_SIZE = 50 * 1024 * 1024;

const { createClient } = window.supabase;
const db = createClient(SUPABASE_URL, SUPABASE_KEY);

let allBatches = [];
let currentBatch = null;
let currentSubject = null;
let adminCode = ""; // Kept only in memory; never stored in local/session storage.

const $ = (id) => document.getElementById(id);

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3500);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[character]);
}

function setBusy(button, busy, busyText = "Please wait...") {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || button.textContent;
  }
}

async function edgeRequest(action, payload = {}, code = adminCode) {
  const headers = {
    "Content-Type": "application/json",
    "apikey": SUPABASE_KEY
  };
  if (code) headers["x-admin-code"] = code;

  const response = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({ action, ...payload })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.error || `Server request failed (${response.status}).`);
  }
  return result;
}

async function adminInsert(table, data) {
  if (!adminCode) throw new Error("Please sign in to the admin dashboard again.");
  const result = await edgeRequest("insert", { table, data });
  return result.data;
}

async function uploadPrivateFile(file, onProgress = () => {}) {
  if (!file) throw new Error("Choose a file first.");
  if (file.size > MAX_FILE_SIZE) {
    throw new Error("This file is larger than the 50 MB upload limit.");
  }

  const signed = await edgeRequest("create-upload-url", {
    fileName: file.name,
    fileSize: file.size
  });

  const { data, error } = await db.storage
    .from(BUCKET_NAME)
    .uploadToSignedUrl(signed.path, signed.token, file, {
      contentType: file.type || "application/octet-stream",
      cacheControl: "3600"
    });

  if (error) throw error;
  onProgress(100);
  return data.path || signed.path;
}

async function getStudyFileUrl(filePath) {
  const result = await edgeRequest("create-download-url", { path: filePath }, "");
  if (!result.signedUrl) throw new Error("The server did not return a file URL.");
  return result.signedUrl;
}

/* ---------- Navigation ---------- */

const pages = {
  home: "homePage",
  batches: "batchesPage",
  batchDetails: "batchDetailsPage",
  subject: "subjectPage",
  materials: "materialsPage",
  adminLogin: "adminLoginPage",
  admin: "adminPage",
  chat: "chatPage"
};

function showPage(page) {
  if (!pages[page]) return;
  if (page === "admin" && !adminCode) page = "adminLogin";

  document.querySelectorAll(".page-section").forEach(section => section.classList.remove("active"));
  const target = $(pages[page]);
  if (target) target.classList.add("active");

  document.querySelectorAll(".nav-item[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  const names = {
    home: "Overview", batches: "Explore Batches", batchDetails: "Batch Details",
    subject: "Subject Lessons", materials: "Study Materials",
    adminLogin: "Admin Access", admin: "Admin Dashboard", chat: "Student Chat"
  };
  if ($("pageName")) $("pageName").textContent = names[page] || "Study";
  $("sidebar")?.classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});
document.querySelectorAll("[data-goto]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.goto));
});
$("mobileMenu")?.addEventListener("click", () => $("sidebar")?.classList.toggle("open"));
$("adminEntry")?.addEventListener("click", () => showPage("adminLogin"));

/* ---------- Student batch library ---------- */

function createBatchCard(batch) {
  const image = batch.cover_image_url
    ? `<img src="${escapeHTML(batch.cover_image_url)}" alt="">`
    : "π";

  return `
    <article class="batch-card" data-batch-id="${escapeHTML(batch.id)}">
      <div class="batch-cover">${image}</div>
      <div class="batch-card-body">
        <div class="batch-tag">EVERGREEN LEARNING</div>
        <h3>${escapeHTML(batch.title)}</h3>
        <p>${escapeHTML(batch.description || "Explore lessons and study materials in this batch.")}</p>
        <div class="batch-card-footer">Explore batch →</div>
      </div>
    </article>`;
}

function renderBatches(batches) {
  const empty = '<div class="empty-state">No published batches yet. Check back soon!</div>';
  if ($("featuredBatches")) {
    $("featuredBatches").innerHTML = batches.length
      ? batches.slice(0, 3).map(createBatchCard).join("")
      : empty;
  }
  if ($("allBatches")) {
    $("allBatches").innerHTML = batches.length
      ? batches.map(createBatchCard).join("")
      : empty;
  }
  if ($("batchCount")) $("batchCount").textContent = batches.length;
  if ($("adminBatchCount")) $("adminBatchCount").textContent = batches.length;
  if ($("batchResultsLabel")) {
    $("batchResultsLabel").textContent = `${batches.length} batch${batches.length === 1 ? "" : "es"} available`;
  }
}

async function loadBatches() {
  if ($("featuredBatches")) $("featuredBatches").innerHTML = '<div class="loading-card">Loading batches...</div>';
  if ($("allBatches")) $("allBatches").innerHTML = '<div class="loading-card">Loading batches...</div>';

  try {
    const { data, error } = await db.from("batches")
      .select("*")
      .eq("is_published", true)
      .order("created_at", { ascending: false });
    if (error) throw error;
    allBatches = data || [];
    renderBatches(allBatches);
  } catch (error) {
    console.error("Batch loading error:", error);
    const message = '<div class="empty-state">Could not load batches. Check Supabase table permissions.</div>';
    if ($("featuredBatches")) $("featuredBatches").innerHTML = message;
    if ($("allBatches")) $("allBatches").innerHTML = message;
    if ($("batchCount")) $("batchCount").textContent = "—";
  }
}

$("batchSearch")?.addEventListener("input", event => {
  const query = event.target.value.trim().toLowerCase();
  const filtered = allBatches.filter(batch =>
    `${batch.title || ""} ${batch.description || ""}`.toLowerCase().includes(query)
  );
  if ($("allBatches")) {
    $("allBatches").innerHTML = filtered.length
      ? filtered.map(createBatchCard).join("")
      : '<div class="empty-state">No matching batches found.</div>';
  }
  if ($("batchResultsLabel")) $("batchResultsLabel").textContent = `${filtered.length} matching batches`;
});

document.addEventListener("click", event => {
  const card = event.target.closest("[data-batch-id]");
  if (card) openBatch(card.dataset.batchId);
});

async function openBatch(batchId) {
  const batch = allBatches.find(item => item.id === batchId);
  if (!batch) return;
  currentBatch = batch;

  $("detailBatchTitle").textContent = batch.title || "";
  $("detailBatchDescription").textContent = batch.description || "Explore the subjects and lessons in this batch.";
  $("subjectList").innerHTML = '<div class="loading-card">Loading subjects...</div>';
  showPage("batchDetails");

  try {
    const { data, error } = await db.from("subjects")
      .select("*")
      .eq("batch_id", batchId)
      .order("position", { ascending: true });
    if (error) throw error;

    if (!data?.length) {
      $("subjectList").innerHTML = '<div class="empty-state">No subjects have been added to this batch yet.</div>';
      return;
    }

    $("subjectList").innerHTML = data.map(subject => `
      <div class="subject-card" data-subject-id="${escapeHTML(subject.id)}">
        <div><h3>${escapeHTML(subject.name)}</h3><p>Open subject and explore its content</p></div>
        <div class="subject-arrow">→</div>
      </div>`).join("");
  } catch (error) {
    console.error("Subject loading error:", error);
    $("subjectList").innerHTML = '<div class="empty-state">Unable to load subjects.</div>';
  }
}

document.addEventListener("click", event => {
  const card = event.target.closest("[data-subject-id]");
  if (card) openSubject(card.dataset.subjectId);
});
$("backToBatch")?.addEventListener("click", () => {
  if (currentBatch) openBatch(currentBatch.id);
});

async function openSubject(subjectId) {
  try {
    const { data, error } = await db.from("subjects").select("*").eq("id", subjectId).single();
    if (error) throw error;
    currentSubject = data;
    $("subjectTitle").textContent = data.name || "Subject";
    $("lessonsContent").innerHTML = '<div class="loading-card">Loading lessons...</div>';
    $("notesContent").innerHTML = "";
    $("dppsContent").innerHTML = "";
    $("videoPlayerArea").classList.add("hidden");
    showPage("subject");
    setActiveTab("lessons");
    await loadSubjectContent(subjectId);
  } catch (error) {
    console.error("Subject error:", error);
    showToast("Could not open this subject.");
  }
}

async function loadSubjectContent(subjectId) {
  try {
    const [lessonsResult, materialsResult] = await Promise.all([
      db.from("lessons").select("*").eq("subject_id", subjectId)
        .eq("is_published", true).order("position", { ascending: true }),
      db.from("materials").select("*").eq("subject_id", subjectId)
        .eq("is_published", true).order("position", { ascending: true })
    ]);
    if (lessonsResult.error) throw lessonsResult.error;
    if (materialsResult.error) throw materialsResult.error;

    renderLessons(lessonsResult.data || []);
    const materials = materialsResult.data || [];
    renderMaterials(materials.filter(item => item.material_type === "notes"), $("notesContent"), "No notes have been uploaded yet.");
    renderMaterials(materials.filter(item => item.material_type === "dpp"), $("dppsContent"), "No DPPs have been uploaded yet.");
  } catch (error) {
    console.error("Content loading error:", error);
    $("lessonsContent").innerHTML = '<div class="empty-state">Could not load this subject content.</div>';
  }
}

function renderLessons(lessons) {
  if (!lessons.length) {
    $("lessonsContent").innerHTML = '<div class="empty-state">No recorded lessons available yet.</div>';
    return;
  }
  $("lessonsContent").innerHTML = lessons.map(lesson => `
    <div class="resource-card">
      <div class="resource-icon">▶</div>
      <div class="resource-info"><h3>${escapeHTML(lesson.title)}</h3><p>${escapeHTML(lesson.description || "Recorded class")}</p></div>
      <button class="resource-action" data-video-id="${escapeHTML(lesson.id)}" data-video-path="${escapeHTML(lesson.video_path || "")}">Watch</button>
    </div>`).join("");
}

function renderMaterials(materials, container, emptyMessage) {
  if (!materials.length) {
    container.innerHTML = `<div class="empty-state">${escapeHTML(emptyMessage)}</div>`;
    return;
  }
  container.innerHTML = materials.map(material => `
    <div class="resource-card">
      <div class="resource-icon">▧</div>
      <div class="resource-info"><h3>${escapeHTML(material.title)}</h3><p>${escapeHTML((material.material_type || "file").toUpperCase())} · Study material</p></div>
      <button class="resource-action" data-material-path="${escapeHTML(material.file_path || "")}">Open</button>
    </div>`).join("");
}

document.addEventListener("click", async event => {
  const videoButton = event.target.closest("[data-video-path]");
  if (videoButton) {
    const path = videoButton.dataset.videoPath;
    const lessonId = videoButton.dataset.videoId;
    if (path && path.startsWith("chunked:") && lessonId) {
      window.open(`video-player.html?lesson=${encodeURIComponent(lessonId)}`, "_blank", "noopener");
    } else if (path) {
      try {
        const url = await getStudyFileUrl(path);
        $("videoPlayerArea").classList.remove("hidden");
        $("videoPlayerArea").innerHTML = `<video controls playsinline style="width:100%;max-height:70vh"><source src="${escapeHTML(url)}">Your browser does not support video playback.</video>`;
        $("videoPlayerArea").scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (error) {
        console.error(error);
        showToast(error.message || "Could not open this video.");
      }
    } else {
      showToast("This lesson does not have a video file yet.");
    }
  }

  const materialButton = event.target.closest("[data-material-path]");
  if (materialButton) {
    try {
      const url = await getStudyFileUrl(materialButton.dataset.materialPath);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error(error);
      showToast(error.message || "Could not open this file.");
    }
  }
});

function setActiveTab(tab) {
  document.querySelectorAll(".content-tab").forEach(button => {
    button.classList.toggle("active", button.dataset.tab === tab);
  });
  $("lessonsContent").classList.toggle("hidden", tab !== "lessons");
  $("notesContent").classList.toggle("hidden", tab !== "notes");
  $("dppsContent").classList.toggle("hidden", tab !== "dpps");
  $("videoPlayerArea").classList.add("hidden");
}
document.querySelectorAll(".content-tab").forEach(button => {
  button.addEventListener("click", () => setActiveTab(button.dataset.tab));
});

/* ---------- Admin login ---------- */

$("adminLoginForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter || $("adminLoginForm").querySelector('button[type="submit"]');
  const enteredCode = $("adminCode").value.trim();
  $("loginError").textContent = "";
  setBusy(button, true, "Verifying...");

  try {
    await edgeRequest("verify", {}, enteredCode);
    adminCode = enteredCode;
    $("adminCode").value = "";
    showPage("admin");
    buildAdminDashboard();
    showToast("Admin access verified.");
  } catch (error) {
    $("loginError").textContent = error.message || "Could not verify the access code.";
  } finally {
    setBusy(button, false);
  }
});

$("adminLogout")?.addEventListener("click", () => {
  adminCode = "";
  showPage("home");
  showToast("You have logged out.");
});

/* ---------- Admin dashboard UI ---------- */

function buildAdminDashboard() {
  const adminPage = $("adminPage");
  if (!adminPage) return;
  if ($("evergreenManager")) {
    refreshAdminLists(); loadManageList(); loadAdminChat(); loadStorageUsage();
    return;
  }

  const manager = document.createElement("div");
  manager.id = "evergreenManager";
  manager.className = "admin-panel";
  manager.innerHTML = `
    <style>
      #evergreenManager{margin-top:24px}
      #evergreenManager .em-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}
      #evergreenManager .em-field{display:flex;flex-direction:column;gap:7px;margin:12px 0}
      #evergreenManager input,#evergreenManager textarea,#evergreenManager select{width:100%;padding:12px 14px;border:1px solid rgba(120,140,130,.35);border-radius:10px;background:rgba(255,255,255,.04);color:inherit;font:inherit}
      #evergreenManager select option{color:#14231d}
      #evergreenManager .em-card{padding:18px;border:1px solid rgba(120,140,130,.25);border-radius:14px;margin:16px 0}
      #evergreenManager .em-muted{opacity:.72;font-size:.9rem}
      #evergreenManager .em-status{min-height:22px;margin-top:10px;font-size:.92rem}
      #evergreenManager button:disabled{opacity:.55;cursor:not-allowed}
      #evergreenManager .em-progress{height:7px;background:rgba(120,140,130,.2);border-radius:20px;overflow:hidden;margin-top:10px}
      #evergreenManager .em-progress span{display:block;height:100%;width:0;background:#22a06b;transition:width .2s}
    </style>
    <div class="section-heading"><div><div class="eyebrow">SECURE CONTENT CONTROL</div><h2>Manage batches and classes</h2><p class="em-muted">Create a batch, add subjects, then upload lessons, notes and DPP PDFs.</p></div></div>
    <div class="em-grid">
      <div class="em-card">
        <h3>1. Create batch</h3>
        <form id="emBatchForm">
          <div class="em-field"><label for="emBatchTitle">Batch name</label><input id="emBatchTitle" required maxlength="120" placeholder="Math King Batch"></div>
          <div class="em-field"><label for="emBatchDescription">Description</label><textarea id="emBatchDescription" rows="3" placeholder="Short batch description"></textarea></div>
          <button class="primary-button" type="submit">Create batch</button>
        </form>
      </div>
      <div class="em-card">
        <h3>2. Add subject</h3>
        <form id="emSubjectForm">
          <div class="em-field"><label for="emSubjectBatch">Choose batch</label><select id="emSubjectBatch" required></select></div>
          <div class="em-field"><label for="emSubjectName">Subject name</label><input id="emSubjectName" required maxlength="100" placeholder="Mathematics"></div>
          <button class="primary-button" type="submit">Add subject</button>
        </form>
      </div>
    </div>
    <div class="em-card">
      <h3>3. Upload content to a subject</h3>
      <form id="emUploadForm">
        <div class="em-grid">
          <div class="em-field"><label for="emUploadBatch">Batch</label><select id="emUploadBatch" required></select></div>
          <div class="em-field"><label for="emUploadSubject">Subject</label><select id="emUploadSubject" required></select></div>
          <div class="em-field"><label for="emContentType">Content type</label><select id="emContentType"><option value="video">Recorded video</option><option value="notes">Notes / PDF</option><option value="dpp">DPP / PDF</option></select></div>
        </div>
        <div class="em-field"><label for="emContentTitle">Title</label><input id="emContentTitle" required maxlength="160" placeholder="Chapter 1 — Introduction"></div>
        <div class="em-field" id="emDescriptionField"><label for="emContentDescription">Description (optional)</label><textarea id="emContentDescription" rows="2" placeholder="Short lesson description"></textarea></div>
        <div class="em-field"><label for="emContentFile">Choose file (videos are split automatically; PDFs up to 50 MB)</label><input id="emContentFile" type="file" required></div>
        <button class="primary-button" type="submit">Upload and publish</button>
        <div class="em-progress"><span id="emProgressBar"></span></div>
        <div class="em-status" id="emUploadStatus" aria-live="polite"></div>
      </form>
    </div>
    <div class="em-card">
      <h3>Content control centre</h3>
      <p class="em-muted">View, hide, publish or permanently delete existing lessons and materials.</p>
      <div class="em-grid">
        <div class="em-field"><label for="emManageType">Content type</label><select id="emManageType"><option value="batches">Batches</option><option value="subjects">Subjects</option><option value="lessons">Video lessons</option><option value="materials">Notes and DPPs</option></select></div>
        <div class="em-field"><label>&nbsp;</label><button class="primary-button" type="button" id="emRefreshManage">Refresh list</button></div>
      </div>
      <div id="emManageList" class="em-muted">Loading content...</div>
    </div>
    <div class="em-card">
      <h3>Student chat moderation</h3>
      <p class="em-muted">Messages automatically expire after 2 minutes. Admin can remove a message immediately.</p>
      <button class="primary-button" type="button" id="emRefreshChat">Refresh messages</button>
      <div id="emChatAdminList" class="em-muted" style="margin-top:12px">Loading messages...</div>
    </div>
    <div class="em-card">
      <h3>Storage usage</h3><div id="emStorageText" class="em-muted">Loading storage usage...</div>
      <div class="em-progress"><span id="emStorageBar"></span></div>
      <button class="primary-button" type="button" id="emRefreshStorage" style="margin-top:12px">Refresh storage</button>
    </div>
    <div class="em-card">
      <h3>Current published batches</h3>
      <div id="emBatchList" class="em-muted">Loading...</div>
    </div>
  `;
  adminPage.appendChild(manager);

  $("emBatchForm").addEventListener("submit", createBatch);
  $("emSubjectForm").addEventListener("submit", createSubject);
  $("emUploadForm").addEventListener("submit", uploadContent);
  $("emSubjectBatch").addEventListener("change", () => refreshSubjectSelects());
  $("emUploadBatch").addEventListener("change", () => refreshSubjectSelects());
  $("emContentType").addEventListener("change", updateFileAccept);
  $("emManageType").addEventListener("change", loadManageList);
  $("emRefreshManage").addEventListener("click", loadManageList);
  $("emRefreshChat").addEventListener("click", loadAdminChat);
  $("emRefreshStorage").addEventListener("click", loadStorageUsage);
  updateFileAccept();
  refreshAdminLists();
  loadManageList(); loadAdminChat(); loadStorageUsage();
}

async function refreshAdminLists() {
  const { data: batches, error } = await db.from("batches")
    .select("*").order("created_at", { ascending: false });
  if (error) {
    showToast("Could not load admin batches: " + error.message);
    return;
  }

  const batchOptions = (batches || []).map(batch =>
    `<option value="${escapeHTML(batch.id)}">${escapeHTML(batch.title)}</option>`
  ).join("");
  const [lessonCount, materialCount] = await Promise.all([
    db.from("lessons").select("id", {count:"exact",head:true}),
    db.from("materials").select("id", {count:"exact",head:true})
  ]);
  if ($("adminLessonCount")) $("adminLessonCount").textContent = lessonCount.error ? "—" : lessonCount.count || 0;
  if ($("adminMaterialCount")) $("adminMaterialCount").textContent = materialCount.error ? "—" : materialCount.count || 0;
  $("emSubjectBatch").innerHTML = batchOptions || '<option value="">Create a batch first</option>';
  $("emUploadBatch").innerHTML = batchOptions || '<option value="">Create a batch first</option>';
  $("emBatchList").innerHTML = batches?.length
    ? batches.map(batch => `<div style="padding:8px 0;border-bottom:1px solid rgba(120,140,130,.2)"><strong>${escapeHTML(batch.title)}</strong> <span>· ${batch.is_published ? "Published" : "Unpublished"}</span></div>`).join("")
    : "No batches yet.";

  await refreshSubjectSelects();
  await loadBatches();
}

async function refreshSubjectSelects() {
  const batchId = $("emUploadBatch")?.value || $("emSubjectBatch")?.value;
  const subjectSelect = $("emUploadSubject");
  if (!subjectSelect) return;
  if (!batchId) {
    subjectSelect.innerHTML = '<option value="">Choose a batch first</option>';
    return;
  }
  const { data, error } = await db.from("subjects")
    .select("*").eq("batch_id", batchId).order("position", { ascending: true });
  if (error) {
    subjectSelect.innerHTML = '<option value="">Could not load subjects</option>';
    return;
  }
  subjectSelect.innerHTML = data?.length
    ? data.map(subject => `<option value="${escapeHTML(subject.id)}">${escapeHTML(subject.name)}</option>`).join("")
    : '<option value="">Add a subject first</option>';
}

async function createBatch(event) {
  event.preventDefault();
  const button = event.submitter;
  setBusy(button, true, "Creating...");
  try {
    const title = $("emBatchTitle").value.trim();
    const description = $("emBatchDescription").value.trim();
    await adminInsert("batches", { title, description, is_published: true });
    $("emBatchForm").reset();
    showToast("Batch created and published.");
    await refreshAdminLists();
  } catch (error) {
    console.error(error);
    showToast(error.message || "Could not create batch.");
  } finally {
    setBusy(button, false);
  }
}

async function createSubject(event) {
  event.preventDefault();
  const button = event.submitter;
  setBusy(button, true, "Adding...");
  try {
    const batch_id = $("emSubjectBatch").value;
    const name = $("emSubjectName").value.trim();
    if (!batch_id || !name) throw new Error("Choose a batch and enter a subject name.");
    const { count, error: countError } = await db.from("subjects")
      .select("id", { count: "exact", head: true }).eq("batch_id", batch_id);
    if (countError) throw countError;
    await adminInsert("subjects", { batch_id, name, position: count || 0 });
    $("emSubjectName").value = "";
    showToast("Subject added.");
    await refreshSubjectSelects();
  } catch (error) {
    console.error(error);
    showToast(error.message || "Could not add subject.");
  } finally {
    setBusy(button, false);
  }
}

function updateFileAccept() {
  const type = $("emContentType")?.value;
  const fileInput = $("emContentFile");
  if (!fileInput) return;
  fileInput.accept = type === "video"
    ? "video/*"
    : ".pdf,application/pdf";
}

const VIDEO_PART_SIZE = 45 * 1024 * 1024;

/* ---------- FIXED SIGNED VIDEO PART UPLOAD ---------- */

async function uploadTusPart(blob, signed, partName, mimeType, onProgress) {
  if (!signed?.path || !signed?.token) {
    throw new Error("The server did not return a valid signed upload URL.");
  }

  const { data, error } = await db.storage
    .from(BUCKET_NAME)
    .uploadToSignedUrl(
      signed.path,
      signed.token,
      blob,
      {
        contentType: mimeType || "video/mp4",
        cacheControl: "3600"
      }
    );

  if (error) throw error;

  onProgress(1);
  return data.path || signed.path;
}

async function uploadChunkedVideo(file, subjectId, title, description, onProgress) {
  const folder = crypto.randomUUID();
  const count = Math.ceil(file.size / VIDEO_PART_SIZE);
  const parts = [];
  let completedBytes = 0;

  for (let index = 0; index < count; index++) {
    const start = index * VIDEO_PART_SIZE;
    const end = Math.min(file.size, start + VIDEO_PART_SIZE);
    const blob = file.slice(start, end, file.type || "video/mp4");

    onProgress((completedBytes / file.size) * 100, `Uploading part ${index + 1} of ${count}…`);

    const signed = await edgeRequest("create-upload-url", {
      fileName: `${file.name}.part-${index + 1}`,
      fileSize: blob.size,
      folder
    });

    const path = await uploadTusPart(
      blob,
      signed,
      `${file.name}.part-${index + 1}`,
      file.type || "video/mp4",
      fraction => onProgress(
        ((completedBytes + blob.size * fraction) / file.size) * 100,
        `Uploading part ${index + 1} of ${count}…`
      )
    );

    parts.push({ index, path, size: blob.size });
    completedBytes += blob.size;
  }

  onProgress(99, "Saving lesson and video manifest…");

  const result = await edgeRequest("publish-chunked-video", {
    subjectId,
    title,
    description,
    totalSize: file.size,
    mimeType: file.type || "video/mp4",
    parts
  });

  onProgress(100, "Upload complete.");
  return result.lessonId;
}

async function uploadContent(event) {
  event.preventDefault();
  const button = event.submitter;
  const file = $("emContentFile").files[0];
  const type = $("emContentType").value;
  const subjectId = $("emUploadSubject").value;
  const title = $("emContentTitle").value.trim();
  const status = $("emUploadStatus");
  const progress = $("emProgressBar");

  setBusy(button, true, "Uploading...");
  status.textContent = "Preparing secure upload...";
  progress.style.width = "0%";

  try {
    if (!file || !subjectId || !title) throw new Error("Complete the form and choose a file.");

    if (type === "video" && file.type && !file.type.startsWith("video/")) {
      throw new Error("For a recorded lesson, choose a video file.");
    }

    if (type !== "video" && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      throw new Error("Notes and DPP uploads must be PDF files.");
    }

    if (type === "video") {
      if (file.size <= 0) throw new Error("The selected video is empty.");

      status.textContent = "Splitting video into upload parts… keep this tab open.";

      await uploadChunkedVideo(
        file,
        subjectId,
        title,
        $("emContentDescription").value.trim(),
        (value, message) => {
          progress.style.width = `${Math.min(100, value)}%`;
          status.textContent = message;
        }
      );
    } else {
      status.textContent = "Uploading PDF…";

      const path = await uploadPrivateFile(
        file,
        value => progress.style.width = `${value}%`
      );

      await adminInsert("materials", {
        subject_id: subjectId,
        title,
        file_path: path,
        material_type: type,
        is_published: true,
        position: 0
      });
    }

    $("emUploadForm").reset();
    updateFileAccept();
    progress.style.width = "100%";
    status.textContent = "Upload complete. Content is published.";
    showToast("Content uploaded and published.");
  } catch (error) {
    console.error("Upload error:", error);
    status.textContent = error.message || "Upload failed.";
    showToast(error.message || "Upload failed.");
  } finally {
    setBusy(button, false);
  }
}

/* ---------- Start ---------- */

async function initialiseStudyPlatform() {
  await loadBatches();
}

initialiseStudyPlatform();


/* ---------- Student chat, live pop-ups and 2-minute expiry ---------- */
const CHAT_TABLE = "student_chat_messages";
let chatName = "";
const chatSessionId = crypto.randomUUID();
let chatChannel = null;
let seenChatIds = new Set();
let chatLastActivity = Date.now();

function chatPopup(name, message) {
  const old = document.querySelector(".chat-pop");
  if (old) old.remove();
  const popup = document.createElement("div");
  popup.className = "chat-pop";
  popup.innerHTML = `<strong>${escapeHTML(name)} sent a message</strong><p>${escapeHTML(message)}</p>`;
  document.body.appendChild(popup);
  setTimeout(() => popup.remove(), 5000);
}

function renderChatMessages(messages) {
  const box = $("chatMessages");
  if (!box) return;
  if (!messages.length) { box.innerHTML = '<div class="empty-state">No recent messages. Start the conversation!</div>'; return; }
  box.innerHTML = messages.map(m => `<div class="chat-message ${m.sender_session === chatSessionId ? "mine" : ""}"><strong>${escapeHTML(m.display_name)}</strong>${escapeHTML(m.message)}<small>${new Date(m.created_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</small></div>`).join("");
  box.scrollTop = box.scrollHeight;
}

async function loadChatMessages() {
  const { data, error } = await db.from(CHAT_TABLE).select("id,display_name,message,created_at")
    .gt("created_at", new Date(Date.now() - 120000).toISOString()).order("created_at", {ascending:true}).limit(100);
  if (error) { $("chatMessages").innerHTML = '<div class="empty-state">Chat is not configured yet. Ask the administrator to apply the chat SQL setup file.</div>'; console.error(error); return; }
  (data || []).forEach(m => seenChatIds.add(m.id));
  renderChatMessages(data || []);
}

function startChatRealtime() {
  if (chatChannel) db.removeChannel(chatChannel);
  chatChannel = db.channel("evergreen-student-chat")
    .on("postgres_changes", {event:"INSERT",schema:"public",table:CHAT_TABLE}, payload => {
      const m = payload.new;
      if (!m || seenChatIds.has(m.id)) return;
      seenChatIds.add(m.id);
      const created = Date.parse(m.created_at);
      if (!Number.isFinite(created) || Date.now() - created >= 120000) return;
      loadChatMessages();
      if (m.sender_session !== chatSessionId) {
        chatPopup(m.display_name, m.message);
        $("chatNavDot")?.classList.remove("hidden");
        if (document.hidden && "Notification" in window && Notification.permission === "granted") {
          const notification = new Notification(`${m.display_name} · Student Chat`, {body:m.message, tag:"evergreen-chat-"+m.id});
          notification.onclick = () => { window.focus(); showPage("chat"); notification.close(); };
        }
      }
    }).subscribe();
}

$("chatJoinForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  const name = $("chatDisplayName").value.trim().replace(/\s+/g," ");
  if (name.length < 2 || name.length > 24) return showToast("Name must be 2–24 characters.");
  chatName = name;
  $("chatIdentity").textContent = `You are chatting as ${chatName}`;
  $("chatJoinPanel").classList.add("hidden"); $("chatRoom").classList.remove("hidden");
  await loadChatMessages(); startChatRealtime();
});

$("chatSendForm")?.addEventListener("submit", async event => {
  event.preventDefault();
  if (!chatName) return showToast("Enter the chat first.");
  const input = $("chatMessageInput"); const message = input.value.trim();
  if (!message) return;
  if (message.length > 500) return showToast("Message is too long.");
  const button = event.submitter; setBusy(button,true,"Sending...");
  try {
    const { error } = await db.from(CHAT_TABLE).insert({display_name:chatName,message,sender_session:chatSessionId});
    if (error) throw error;
    input.value = ""; chatLastActivity = Date.now();
  } catch (error) { showToast(error.message || "Could not send message."); }
  finally { setBusy(button,false); }
});

$("chatNotifications")?.addEventListener("click", async () => {
  if (!("Notification" in window)) return showToast("This browser does not support notifications.");
  const permission = await Notification.requestPermission();
  showToast(permission === "granted" ? "Browser notifications enabled." : "Notifications were not enabled. In-site pop-ups will still work.");
  $("chatNotifications").textContent = permission === "granted" ? "Notifications enabled ✓" : "Enable notifications";
});

/* Keep chat history short in the UI even if the cleanup task is momentarily delayed. */
setInterval(() => {
  if (chatName && $("chatRoom") && !$("chatRoom").classList.contains("hidden")) loadChatMessages();
}, 15000);

/* ---------- Admin content controls and moderation ---------- */
const ADMIN_TABLES = new Set(["batches","subjects","lessons","materials"]);
async function loadManageList() {
  const table = $("emManageType")?.value; const target = $("emManageList");
  if (!target || !ADMIN_TABLES.has(table)) return;
  target.textContent = "Loading...";
  try {
    const result = await edgeRequest("admin-list", {table});
    const rows = result.data || [];
    if (!rows.length) { target.textContent = "No records found."; return; }
    target.innerHTML = rows.map(row => {
      const label = row.title || row.name || row.id;
      const published = row.is_published;
      return `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 0;border-bottom:1px solid rgba(120,140,130,.2)"><div><strong>${escapeHTML(label)}</strong><div class="em-muted">${escapeHTML(row.id)} · ${published === undefined ? "Record" : published ? "Published" : "Hidden"}</div></div><div style="display:flex;gap:7px"><button type="button" class="text-button" data-edit-id="${escapeHTML(row.id)}" data-edit-table="${table}" data-edit-title="${escapeHTML(row.title || row.name || "")}" data-edit-description="${escapeHTML(row.description || "")}">Edit</button><button type="button" class="text-button" data-toggle-id="${escapeHTML(row.id)}" data-toggle-table="${table}" data-toggle-value="${published === false ? "true" : "false"}" ${published === undefined ? "disabled" : ""}>${published === false ? "Publish" : "Hide"}</button><button type="button" class="text-button" data-delete-id="${escapeHTML(row.id)}" data-delete-table="${table}">Delete</button></div></div>`;
    }).join("");
  } catch (error) { target.textContent = error.message || "Could not load records."; }
}

$("emManageList")?.addEventListener("click", async event => {
  const toggle = event.target.closest("[data-toggle-id]");
  const del = event.target.closest("[data-delete-id]");
  try {
    const edit = event.target.closest("[data-edit-id]");
    if (edit) {
      const table = edit.dataset.editTable;
      const currentTitle = edit.dataset.editTitle || "";
      const nextTitle = prompt("Edit title / name:", currentTitle);
      if (nextTitle === null) return;
      if (!nextTitle.trim()) return showToast("Title cannot be empty.");
      const patch = table === "subjects" ? {name:nextTitle.trim()} : {title:nextTitle.trim()};
      if (["batches","lessons"].includes(table)) {
        const nextDescription = prompt("Edit description (leave blank for none):", edit.dataset.editDescription || "");
        if (nextDescription !== null) patch.description = nextDescription.trim();
      }
      await edgeRequest("admin-update", {table,id:edit.dataset.editId,data:patch});
      showToast("Changes saved."); await loadManageList(); await refreshAdminLists();
    }
    if (toggle) {
      await edgeRequest("admin-update", {table:toggle.dataset.toggleTable,id:toggle.dataset.toggleId,data:{is_published:toggle.dataset.toggleValue === "true"}});
      showToast("Content visibility updated."); await loadManageList(); await loadBatches();
    }
    if (del) {
      if (!confirm("Permanently delete this item and its associated uploaded files where applicable?")) return;
      await edgeRequest("admin-delete", {table:del.dataset.deleteTable,id:del.dataset.deleteId});
      showToast("Item deleted."); await loadManageList(); await refreshAdminLists();
    }
  } catch (error) { showToast(error.message || "Action failed."); }
});

async function loadAdminChat() {
  const target = $("emChatAdminList"); if (!target) return;
  target.textContent = "Loading messages...";
  try {
    const result = await edgeRequest("admin-chat-list");
    const rows = result.data || [];
    target.innerHTML = rows.length ? rows.map(m => `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:9px 0;border-bottom:1px solid rgba(120,140,130,.2)"><div><strong>${escapeHTML(m.display_name)}</strong><div>${escapeHTML(m.message)}</div><small>${new Date(m.created_at).toLocaleString()}</small></div><button class="text-button" data-chat-delete="${escapeHTML(m.id)}">Delete</button></div>`).join("") : "No recent messages.";
  } catch (error) { target.textContent = error.message || "Could not load chat messages. Apply the SQL setup first."; }
}

$("emChatAdminList")?.addEventListener("click", async event => {
  const button = event.target.closest("[data-chat-delete]"); if (!button) return;
  try { await edgeRequest("admin-chat-delete", {id:button.dataset.chatDelete}); showToast("Message deleted."); await loadAdminChat(); }
  catch (error) { showToast(error.message || "Could not delete message."); }
});

async function loadStorageUsage() {
  const label = $("emStorageText"), bar = $("emStorageBar"); if (!label || !bar) return;
  try {
    const result = await edgeRequest("get-storage-usage");
    const used = Number(result.usedBytes || 0), quota = Number(result.quotaBytes || 1073741824);
    const fmt = n => n >= 1073741824 ? (n/1073741824).toFixed(2)+" GB" : n >= 1048576 ? (n/1048576).toFixed(1)+" MB" : (n/1024).toFixed(1)+" KB";
    label.textContent = `${fmt(used)} used of ${fmt(quota)} (${Number(result.percent || 0).toFixed(1)}%)`;
    bar.style.width = `${Math.min(100,Number(result.percent || 0))}%`;
  } catch (error) { label.textContent = error.message || "Storage usage unavailable."; }
}

document.addEventListener("visibilitychange", () => { if (!document.hidden && chatName) loadChatMessages(); });
