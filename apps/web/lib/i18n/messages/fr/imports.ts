const messages: Record<string, string> = {
  "Locate existing containers and volumes on a server. The scan is read-only.":
    "Repérez les conteneurs et volumes existants sur un serveur. L’analyse se fait en lecture seule.",
  Container: "Conteneur",
  "Not configured": "Non configuré",
  "Access disabled": "Accès désactivé",
  "Fingerprint to verify": "Empreinte à vérifier",
  "Missing network": "Réseau manquant",
  Eligible: "Éligible",
  "Never checked": "Jamais contrôlé",
  Fresh: "Fraîche",
  Stale: "Périmée",
  "No SSH connection is configured for this server. The scan will be refused.":
    "Aucune connexion SSH n’est configurée pour ce serveur. L’analyse sera refusée.",
  "SSH access is disabled on this server. Re-enable it from its details page to scan the host.":
    "L’accès SSH est désactivé sur ce serveur. Réactivez-le depuis sa fiche pour analyser l’hôte.",
  "The SSH fingerprint has not been confirmed yet. Verify it from the server details page before starting the scan.":
    "L’empreinte SSH n’est pas encore confirmée. Vérifiez-la depuis la fiche serveur avant de lancer l’analyse.",
  "This server is not attached to any network. Assign it a network before scanning.":
    "Ce serveur n’est rattaché à aucun réseau. Associez-lui un réseau avant l’analyse.",
  "{address} · port 22 verified": "{address} · port 22 vérifié",
  "No known SSH observation. The scan can continue but the report will flag a stale observation.":
    "Aucune observation SSH connue. L’analyse peut continuer mais le rapport signalera une observation périmée.",
  "Last observation on {date}": "Dernière observation le {date}",
  "Last observation on {date}. Run a server diagnostic again to refresh it.":
    "Dernière observation le {date}. Relancez un diagnostic serveur pour la rafraîchir.",
  "Servers unavailable.": "Serveurs indisponibles.",
  "Observation failed.": "Observation impossible.",
  "Observation failed": "Observation impossible",
  "Servers unavailable": "Serveurs indisponibles",
  "Scan unavailable on this server": "Analyse indisponible sur ce serveur",
  "{detail} The scan remains read-only and does not modify anything on the host.":
    "{detail} L’analyse reste en lecture seule et ne modifie rien sur l’hôte.",
  "All types": "Tous les types",
  "All states": "Tous les états",
  Running: "En cours",
  Inactive: "Inactifs",
  Retry: "Réessayer",
  Refresh: "Actualiser",
  "Scan a server": "Analyser un serveur",
  "The read inventories containers and volumes over SSH, without writing to the host. Any observed resource remains":
    "La lecture inventorie les conteneurs et volumes via SSH, sans écriture sur l’hôte. Toute ressource observée reste",
  "; no adoption, write or deletion is performed.":
    " ; aucune adoption, écriture ou suppression n’est effectuée.",
  "Loading servers": "Chargement des serveurs",
  "Loading servers…": "Chargement des serveurs…",
  "No servers": "Aucun serveur",
  "Add a verified server before starting a read-only observation.":
    "Ajoutez un serveur vérifié avant de lancer une observation en lecture seule.",
  "The SSH diagnostic must be verified and recent to read containers.":
    "Le diagnostic SSH doit être vérifié et récent pour lire les conteneurs.",
  "Verified server to read containers and volumes from.":
    "Serveur vérifié sur lequel lire les conteneurs et volumes.",
  Server: "Serveur",
  "Select a server": "Sélectionner un serveur",
  "Scan read-only": "Analyser en lecture seule",
  "Selected server": "Serveur sélectionné",
  "Failure domain {name}": "Domaine de panne {name}",
  "Failure domain not declared": "Domaine de panne non déclaré",
  " · network {network}": " · réseau {network}",
  "SSH access": "Accès SSH",
  "Open server details": "Ouvrir la fiche serveur",
  "SSH observation": "Observation SSH",
  "Read only": "Lecture seule",
  Unmanaged: "Non géré",
  "Stale observation": "Observation périmée",
  "Scan results": "Résultats de l’analyse",
  "Observed on {date} · read-only · automatic adoption unavailable":
    "Observé le {date} · lecture seule · adoption automatique non disponible",
  Network: "Réseau",
  Reachable: "Accessible",
  "Observation freshness": "Fraîcheur de l’observation",
  "Fresh observation": "Observation fraîche",
  "Checked on {date}": "Contrôlé le {date}",
  "Not available in this version: no resource is adopted or modified.":
    "Non disponible dans cette version : aucune ressource n’est adoptée ni modifiée.",
  "Observed containers": "Conteneurs observés",
  "Inactive containers": "Conteneurs inactifs",
  "Observed volumes": "Volumes observés",
  "Reported conflicts": "Conflits signalés",
  "Points of attention": "Points d’attention",
  "{count} container": "{count} conteneur",
  "{count} containers": "{count} conteneurs",
  " · {count} shown": " · {count} affiché",
  "No containers observed.": "Aucun conteneur observé.",
  "Search for a container": "Rechercher un conteneur",
  "Name, image, type or state": "Nom, image, type ou état",
  "Filter containers by type": "Filtrer les conteneurs par type",
  "Filter containers by state": "Filtrer les conteneurs par état",
  Reset: "Réinitialiser",
  "Observed containers in read-only mode":
    "Conteneurs observés en lecture seule",
  State: "État",
  Lifecycle: "Cycle de vie",
  "No results": "Aucun résultat",
  "Try another name, another image or another filter.":
    "Essayez un autre nom, une autre image ou un autre filtre.",
  "No volumes observed.": "Aucun volume observé.",
  "Search for a volume": "Rechercher un volume",
  "Volume name": "Nom du volume",
  "Observed volumes in read-only mode": "Volumes observés en lecture seule",
  "No volume matches this search.":
    "Aucun volume ne correspond à cette recherche.",
};

export default messages;
