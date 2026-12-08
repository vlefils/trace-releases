"use strict";
const bundledPublication = document.getElementById("publicationData");
const publication = bundledPublication ? Promise.resolve(JSON.parse(bundledPublication.textContent)) : fetch("./publication.json").then(r => r.json());
// Translate only the matching published wording. An operator's custom disclosure takes precedence.
const standardDisclosure = {
  hosting: "Supabase, base de données et fonction de collecte à Paris (France)",
  transfers: "Certaines métadonnées techniques et opérations d’assistance peuvent être traitées hors de l’Espace économique européen dans les conditions prévues par l’accord de traitement des données de Supabase."
};
publication.then(meta => {
  for (const element of document.querySelectorAll("[data-field]")) {
    const field = element.dataset.field;
    if (meta[field]) element.textContent = element.dataset.translation && meta[field] === standardDisclosure[field]
      ? element.dataset.translation : meta[field];
  }
}).catch(() => {});
