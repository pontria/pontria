const messages: Record<string, string> = {
  ", without opening a port on the host network.":
    ", sans ouvrir de port sur le réseau de l’hôte.",
  "Network access": "Accès réseau",
  "Tool access": "Accès à l’outil",
  "Access the tool": "Accéder à l’outil",
  "Action failed": "Action impossible",
  Refresh: "Actualiser",
  "Database administration": "Administration de bases",
  "Listen address": "Adresse d’écoute",
  Cancel: "Annuler",
  None: "Aucune",
  "No container": "Aucun conteneur",
  "No deployments": "Aucun déploiement",
  "No tools found": "Aucun outil trouvé",
  "No port is published for this deployment. Edit the deployment and enter a published port to open the tool interface.":
    "Aucun port n’est publié pour ce déploiement. Modifiez le déploiement et renseignez un port publié pour ouvrir l’interface de l’outil.",
  "No results": "Aucun résultat",
  "No changes are applied before reviewing and confirming the plan. Named volumes are retained on removal.":
    "Aucune modification n’est appliquée avant la revue et la confirmation du plan. Les volumes nommés sont conservés lors d’un retrait.",
  Draft: "Brouillon",
  "Tool catalog": "Catalogue d’outils",
  "Catalog of ready-to-deploy tools: Uptime Kuma, pgAdmin 4, Gotify…":
    "Catalogue d’outils prêts à déployer : Uptime Kuma, pgAdmin 4, Gotify…",
  "This deployment has been removed: the tool is no longer accessible.":
    "Ce déploiement a été retiré : l’outil n’est plus accessible.",
  "This deployment no longer exists in this workspace or the address is incorrect.":
    "Ce déploiement n’existe plus dans cet espace ou l’adresse est incorrecte.",
  "Loading deployments…": "Chargement des déploiements…",
  "Loading deployment…": "Chargement du déploiement…",
  "Path where the volume is mounted in the container.":
    "Chemin où le volume est monté dans le conteneur.",
  "Choose the image, ports, volume and access mode.":
    "Choisir l’image, les ports, le volume et le mode d’accès.",
  "Choose a ready-to-use tool or configure a stateless service manually.":
    "Choisissez un outil prêt à l’emploi ou configurez un service stateless manuellement.",
  "Declared configuration": "Configuration déclarée",
  "Volume purge confirmation": "Confirmation de purge des volumes",
  "Server SSH connection unavailable": "Connexion SSH du serveur indisponible",
  Retained: "Conservé",
  Container: "Conteneur",
  "Copy SSH tunnel command": "Copier la commande de tunnel SSH",
  "Copy tool address": "Copier l’adresse de l’outil",
  "Copy local tool address": "Copier l’adresse locale de l’outil",
  "Copy published address": "Copier l’adresse publiée",
  "Copy configuration fingerprint": "Copier l’empreinte de configuration",
  "Copy {name}": "Copier {name}",
  Created: "Créé le",
  "Unable to request purge.": "Demande de purge impossible.",
  "From a template": "Depuis un modèle",
  "Last check: {date}.": "Dernier contrôle : {date}.",
  "Last update": "Dernière mise à jour",
  "Latest operation": "Dernière opération",
  "Latest purge": "Dernière purge",
  "Data unavailable.": "Données indisponibles.",
  Unhealthy: "Défaillant",
  Degraded: "Dégradé",
  Deployment: "Déploiement",
  "Deployment unavailable": "Déploiement indisponible",
  "Deployment not found": "Déploiement introuvable",
  "Deployment {name}": "Déploiement {name}",
  Deployments: "Déploiements",
  "Deployments unavailable": "Déploiements indisponibles",
  Deploy: "Déployer",
  "Deploy {name}": "Déployer {name}",
  "Deploy a tool from the catalog or configure a stateless service on a verified server to get started.":
    "Déployez un outil du catalogue ou configurez un service stateless sur un serveur vérifié pour commencer.",
  "Configuration fingerprint": "Empreinte de configuration",
  "Try another name, image, server or state.":
    "Essayez un autre nom, image, serveur ou état.",
  "Try another name, purpose or category.":
    "Essayez un autre nom, un usage ou une catégorie.",
  Close: "Fermer",
  "Close catalog": "Fermer le catalogue",
  "Filter by state": "Filtrer par état",
  "Keep the terminal open while using it. If the local port is already in use on your machine, replace the first number in the command and the port in the address with another free port.":
    "Gardez le terminal ouvert pendant l’utilisation. Si le port local est déjà occupé sur votre poste, remplacez le premier numéro de la commande et le port de l’adresse par un autre port libre.",
  Generation: "Génération",
  "Observed generation {generation}": "Génération observée {generation}",
  Generate: "Générer",
  "Verified host on which the container will run.":
    "Hôte vérifié sur lequel le conteneur sera exécuté.",
  "Image (catalog)": "Image (catalogue)",
  "Image available in the lab catalog.":
    "Image disponible dans le catalogue du laboratoire.",
  "Pinned image": "Image épinglée",
  Unknown: "Inconnue",
  Unreachable: "Injoignable",
  "Never (image preloaded on the host)": "Jamais (image préchargée sur l’hôte)",
  "I confirm applying this plan to the target resource.":
    "Je confirme l’application de ce plan sur la ressource ciblée.",
  "Confirmation is disabled while blocking prerequisites exist. Closing returns to the deployments list.":
    "La confirmation est désactivée tant que des prérequis bloquants existent. Fermer revient à la liste des déploiements.",
  "Leave empty to keep the existing secret, or enter a new value to replace it.":
    "Laisser vide pour conserver le secret existant, ou saisir une nouvelle valeur pour le remplacer.",
  "Run the command in a terminal:": "Lancez la commande dans un terminal :",
  "Run the check to verify SSH access, Docker, Compose and the availability of the published port on the target server.":
    "Lancez la vérification pour contrôler l’accès SSH, Docker, Compose et la disponibilité du port publié sur le serveur cible.",
  "The port is published on all server interfaces; protect access with a firewall, VPN or TLS reverse proxy.":
    "Le port est publié sur toutes les interfaces du serveur ; protégez l’accès par pare-feu, VPN ou reverse proxy TLS.",
  "Removal is in progress: the tool will be inaccessible once the operation completes.":
    "Le retrait est en cours : l’outil sera inaccessible une fois l’opération terminée.",
  "The server is reachable, Docker and Compose are available and the published port is free.":
    "Le serveur est joignable, Docker et Compose sont disponibles et le port publié est libre.",
  "The volume is retained on removal. Permanent purge will be available once the deployment has been removed.":
    "Le volume est conservé lors du retrait. La purge définitive sera disponible une fois le déploiement retiré.",
  "Prerequisites are met": "Les prérequis sont remplis",
  "Secrets are encrypted in Pontria and are never displayed again after creation. No changes are applied before reviewing and confirming the plan.":
    "Les secrets sont chiffrés dans Pontria et ne sont jamais réaffichés après création. Aucune modification n’est appliquée avant la revue et la confirmation du plan.",
  "License · source": "Licence · source",
  "The server SSH address is unavailable: use":
    "L’adresse SSH du serveur est indisponible : utilisez",
  "Applying will execute the phases above on the target deployment.":
    "L’application exécutera les phases ci-dessus sur le déploiement ciblé.",
  "The tool is reachable from the server network. Allow the port only for trusted networks and protect the interface with TLS and authentication, or a VPN.":
    "L’outil est joignable depuis le réseau du serveur. Autorisez le port uniquement pour les réseaux de confiance et protégez l’interface par TLS et authentification, ou par un VPN.",
  "The tool stays on the host; its details provide an SSH tunnel command to open it from your workstation.":
    "L’outil reste sur l’hôte ; sa fiche fournit une commande de tunnel SSH pour l’ouvrir depuis votre poste.",
  "The tool will be reachable from the host network. Prefer loopback with an SSH tunnel or an authenticated reverse proxy.":
    "L’outil sera joignable depuis le réseau de l’hôte. Privilégiez la boucle locale et un tunnel SSH ou un reverse proxy authentifié.",
  "The tool listens only on the server loopback interface. The SSH tunnel below makes it accessible in your browser at the address":
    "L’outil écoute uniquement en boucle locale sur le serveur. Le tunnel SSH ci-dessous le rend accessible dans votre navigateur à l’adresse",
  Updated: "Mise à jour",
  "How to access the tool interface.": "Mode d’accès à l’interface de l’outil.",
  "Edit deployment": "Modifier le déploiement",
  "Edit deployment {name}": "Modifier le déploiement {name}",
  "Edit {name}": "Modifier {name}",
  Template: "Modèle",
  "Reason: {reason}": "Motif : {reason}",
  "Deployment name": "Nom du déploiement",
  "Unique service name in this workspace (lowercase, digits and hyphens).":
    "Nom unique du service dans cet espace (minuscules, chiffres et tirets).",
  "Unique service name in this workspace (lowercase, digits, hyphens and underscores).":
    "Nom unique du service dans cet espace (minuscules, chiffres, tirets et tirets bas).",
  "Unique service name in this workspace.":
    "Nom unique du service dans cet espace.",
  No: "Non",
  "New stateless deployment": "Nouveau déploiement stateless",
  Observability: "Observabilité",
  Operation: "Opération",
  "Recent operations": "Opérations récentes",
  Yes: "Oui",
  "Open the tool in your browser:": "Ouvrez l’outil dans votre navigateur :",
  "Open the tool": "Ouvrir l’outil",
  "Next page": "Page suivante",
  Custom: "Personnalisé",
  "Unable to build edit plan.": "Plan de modification impossible.",
  "Unable to build removal plan.": "Plan de retrait impossible.",
  "Unable to build plan.": "Plan impossible.",
  "Mount point": "Point de montage",
  "Access point": "Point d’accès",
  Notes: "Points d’attention",
  "TCP port listened on by the process inside the container.":
    "Port TCP écouté par le processus dans le conteneur.",
  "Port exposed on the host. Leave empty not to publish.":
    "Port exposé sur l’hôte. Laisser vide pour ne pas publier.",
  "Port exposed on all interfaces": "Port exposé sur toutes les interfaces",
  "Internal port": "Port interne",
  "Published port": "Port publié",
  "Published port (optional)": "Port publié (facultatif)",
  "Port listened on by the process inside the container.":
    "Port écouté par le processus dans le conteneur.",
  "First page": "Première page",
  Provisioning: "Provisionnement",
  "Preflight unavailable.": "Préflight indisponible.",
  "Prepare removal": "Préparer le retrait",
  Prerequisites: "Prérequis",
  "Blocking prerequisites": "Prérequis bloquants",
  "Prerequisites passed": "Prérequis validés",
  "Unable to preview template.": "Prévisualisation du modèle impossible.",
  "Preview failed": "Prévisualisation impossible",
  "Preview plan": "Prévisualiser le plan",
  Ready: "Prêt",
  "Purge in progress": "Purge en cours",
  "Purge queued": "Purge en file",
  "Purge failed": "Purge impossible",
  "Irreversible purge": "Purge irréversible",
  "Purge volumes": "Purger les volumes",
  "Search the tool catalog": "Rechercher dans le catalogue d’outils",
  "Search a deployment, a server": "Rechercher un déploiement, un serveur",
  "Search a tool, a purpose": "Rechercher un outil, un usage",
  "Search · deployments": "Rechercher · les déploiements",
  "Pinned or tagged Docker image reference available on the host.":
    "Reference d’image Docker épinglée ou taguée, disponible sur l’hôte.",
  Replace: "Remplacez",
  Resource: "Ressource",
  "Deleted resource": "Ressource supprimée",
  Removed: "Retiré",
  Removal: "Retrait",
  Removing: "Retrait en cours",
  "Find deployed services and track their operations.":
    "Retrouvez les services déployés et suivez leurs opérations.",
  "Plan review": "Revue du plan",
  Retry: "Réessayer",
  "Network (all interfaces)": "Réseau (toutes interfaces)",
  Healthy: "Sain",
  "Enter {name}": "Saisir {name}",
  Health: "Santé",
  Backups: "Sauvegardes",
  "Encrypted secret": "Secret chiffré",
  "Secret kept if left empty": "Secret conservé si vide",
  Server: "Serveur",
  "Target server": "Serveur cible",
  "If missing (Docker Compose pulls the image)":
    "Si absente (Docker Compose télécharge l’image)",
  Tracking: "Suivi",
  "Operation tracking": "Suivi de l’opération",
  "Unable to delete from list.": "Suppression de la liste impossible.",
  "Permanently deletes the retained Docker volumes on the server. Make sure no container is using them and back up the data before continuing.":
    "Supprime définitivement les volumes Docker conservés sur le serveur. Vérifiez qu’aucun conteneur ne les utilise et sauvegardez les données avant de continuer.",
  "Delete from list": "Supprimer de la liste",
  "Delete the entry from the list to permanently remove the tool and free its name.":
    "Supprimez la fiche de la liste pour retirer définitivement l’outil et libérer son nom.",
  Deleted: "Supprimé",
  "Select a server": "Sélectionner un serveur",
  "All volumes of this deployment have been deleted.":
    "Tous les volumes de ce déploiement sont supprimés.",
  "All states": "Tous les états",
  "All interfaces exposed": "Toutes interfaces exposées",
  "SSH tunnel": "Tunnel SSH",
  "SSH tunnel (loopback)": "Tunnel SSH (boucle locale)",
  "Image pull policy": "Téléchargement de l’image",
  "Value not displayed": "Valeur non affichée",
  "Variables and secrets": "Variables et secrets",
  View: "Voir",
  "Docker volume retained between redeployments (optional).":
    "Volume Docker conservé entre les redéploiements (facultatif).",
  "Docker volume retained between redeployments.":
    "Volume Docker conservé entre les redéploiements.",
  "Retained volume (optional)": "Volume conservé (facultatif)",
  "Retained volumes": "Volumes conservés",
  "Volumes purged": "Volumes purgés",
  "Check failed": "Vérification impossible",
  "Check prerequisites": "Vérifier les prérequis",
  "Verify that the host firewall allows this port for your network. Without an explicit rule, access will remain blocked.":
    "Vérifiez que le pare-feu de l’hôte autorise ce port pour votre réseau. Sans règle explicite, l’accès restera bloqué.",
  "in the command with the host's SSH connection details.":
    "dans la commande par les informations de connexion SSH de l’hôte.",
  "from your browser.": "depuis votre navigateur.",
  "official repository": "dépôt officiel",
  and: "et",
  "generation {generation}": "génération {generation}",
  "http://<server-address>:{port}{path}":
    "http://<adresse-serveur>:{port}{path}",
  "revision {revision}": "révision {revision}",
  server: "serveur",
  user: "utilisateur",
  Failed: "Échec",
  State: "État",
  "Deployment state": "État du déploiement",
};

export default messages;
