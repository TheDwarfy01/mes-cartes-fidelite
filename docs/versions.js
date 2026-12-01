"use strict";
const repo = "TheDwarfy01/mes-cartes-fidelite";
const box = document.getElementById("release");
const permanent = "https://github.com/" + repo + "/releases/latest/download/Mes-Cartes-Fidelite.apk";
async function loadVersion() {
  try {
    const response = await fetch("https://api.github.com/repos/" + repo + "/releases/latest", {credentials:"omit", referrerPolicy:"no-referrer"});
    if (!response.ok) return;
    const release = await response.json();
    if (release.draft || typeof release.tag_name !== "string") return;
    const assets = (Array.isArray(release.assets) ? release.assets : []).filter(a => typeof a.browser_download_url === "string" && a.browser_download_url.startsWith("https://github.com/" + repo + "/releases/download/"));
    const apk = assets.find(a => a.name === "Mes-Cartes-Fidelite.apk") || assets.find(a => a.name === "Cartes-Fidelite-Famille-test.apk");
    if (!apk) return;
    const title = document.createElement("h3");
    title.textContent = "Dernier APK · " + release.tag_name;
    const p = document.createElement("p");
    const date = new Date(release.published_at);
    p.textContent = "Version Android" + (Number.isFinite(apk.size) ? " · " + (apk.size/1000000).toLocaleString("fr-FR",{maximumFractionDigits:1}) + " Mo" : "") + (!Number.isNaN(date.getTime()) ? " · publiée le " + date.toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"}) : "") + ". Les modifications en développement ne sont pas nécessairement présentes.";
    const link = document.createElement("a");
    link.className = "button primary";
    link.href = apk.name === "Mes-Cartes-Fidelite.apk" ? permanent : apk.browser_download_url;
    document.querySelectorAll('a[href="'+permanent+'"]').forEach(a => { a.href = link.href; });
    link.textContent = "Télécharger Mes Cartes Fidélité";
    box.replaceChildren(title,p,link);
  } catch (_) { /* conserver le lien permanent de secours */ }
}
if (box) loadVersion();
