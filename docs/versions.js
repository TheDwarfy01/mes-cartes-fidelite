"use strict";
const repo = "TheDwarfy01/mes-cartes-fidelite";
const box = document.getElementById("release");
function show(message) {
  const p = document.createElement("p");
  p.textContent = message;
  box.replaceChildren(p);
}
async function loadVersion() {
  try {
    const response = await fetch("https://api.github.com/repos/" + repo + "/releases/latest", {credentials:"omit", referrerPolicy:"no-referrer"});
    if (response.status === 404) { show("Aucune version stable publiée pour le moment."); return; }
    if (!response.ok) throw new Error("GitHub unavailable");
    const release = await response.json();
    if (release.draft || release.prerelease || typeof release.tag_name !== "string") { show("Aucune version stable publiée pour le moment."); return; }
    const apk = (Array.isArray(release.assets) ? release.assets : []).find(a => typeof a.name === "string" && /\.apk$/i.test(a.name) && !/debug|unsigned|test/i.test(a.name) && typeof a.browser_download_url === "string" && a.browser_download_url.startsWith("https://github.com/" + repo + "/releases/download/"));
    const title = document.createElement("h3");
    title.textContent = release.tag_name;
    const p = document.createElement("p");
    p.textContent = apk ? "APK publié dans la dernière release stable." : "Cette release ne contient pas d’APK public identifié.";
    box.replaceChildren(title,p);
    const link = document.createElement("a");
    link.className = "button primary";
    link.href = apk ? apk.browser_download_url : "https://github.com/" + repo + "/releases/latest";
    link.textContent = apk ? "Télécharger l’APK" : "Consulter la release";
    box.append(link);
  } catch (_) { show("Impossible de consulter les versions actuellement. Utilisez le lien GitHub Releases ci-dessous."); }
}
if (box) loadVersion();
