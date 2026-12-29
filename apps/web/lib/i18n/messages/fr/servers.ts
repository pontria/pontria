const messages: Record<string, string> = {
  "Add servers and verify their connection.":
    "Ajoutez des serveurs et vérifiez leur connexion.",
  Servers: "Serveurs",
  "The panel could not process the request.":
    "Le panneau n’a pas pu traiter la demande.",
  "Not configured": "Non configuré",
  Disabled: "Désactivé",
  "Stale observation": "Observation périmée",
  Connected: "Connecté",
  "Refused or unreachable": "Refusé ou injoignable",
  Unknown: "Inconnue",
  "Transfer verified": "Transfert vérifié",
  Failed: "Échec",
  Available: "Disponible",
  Missing: "Absent",
  "Inventory unavailable.": "Inventaire indisponible.",
  "Close form": "Fermer le formulaire",
  "Add server": "Ajouter un serveur",
  "Configure SSH connection": "Configurer la connexion SSH",
  "The SSH connection still needs to be configured.":
    "La connexion SSH reste à configurer.",
  "Inventory unavailable": "Inventaire indisponible",
  "Try again": "Réessayer",
  "Loading servers…": "Chargement des serveurs…",
  servers: "les serveurs",
  "No servers": "Aucun serveur",
  "Connection to configure": "Connexion à configurer",
  "First page": "Première page",
  "Next page": "Page suivante",
  "Could not add the server.": "Impossible d’ajouter le serveur.",
  "Configure SSH for {name}": "Configurer SSH pour {name}",
  "Name displayed in the inventory and lists.":
    "Nom affiché dans l’inventaire et les listes.",
  "Server name": "Nom du serveur",
  "IP address or hostname, without http:// or https://. The allowed network is inferred automatically.":
    "Adresse IP ou nom d’hôte, sans http:// ni https://. Le réseau autorisé est déduit automatiquement.",
  "SSH address": "Adresse SSH",
  "host.example.org": "hote.example.org",
  "SSH service port. The usual value is 22.":
    "Port du service SSH. La valeur habituelle est 22.",
  "SSH port": "Port SSH",
  "Dedicated account used by the panel to connect.":
    "Compte dédié utilisé par le panneau pour se connecter.",
  "Dedicated SSH account": "Compte SSH dédié",
  "Network path used by the panel to reach the host.":
    "Chemin réseau utilisé par le panneau pour joindre l’hôte.",
  "SSH path": "Chemin SSH",
  "First confirm a bastion host key in this space.":
    "Confirmez d’abord la clé d’hôte d’un bastion dans cet espace.",
  "Already verified bastion used to reach this server.":
    "Bastion déjà vérifié utilisé pour joindre ce serveur.",
  "Verified bastion": "Bastion vérifié",
  "Select a bastion": "Sélectionner un bastion",
  "Advanced options (high availability)":
    "Options avancées (haute disponibilité)",
  "Logical failure domain, for example eu-west-a. Optional for a standalone server; required with distinct values for nodes in an HA cluster.":
    "Zone de panne logique, par exemple eu-west-a. Facultatif pour un serveur isolé ; requis avec des valeurs distinctes pour les nœuds d’un cluster HA.",
  "Failure domain (optional)": "Domaine de panne (facultatif)",
  "Server already present": "Serveur déjà présent",
  "{name} already uses {address}:{port}. You can continue, especially for a test, but avoid duplicates in normal use.":
    "{name} utilise déjà {address}:{port}. Vous pouvez continuer, notamment pour un test, mais évitez les doublons en usage normal.",
  "Save connection": "Enregistrer la connexion",
  "Create server": "Créer le serveur",
  Cancel: "Annuler",
  "Copy {label}": "Copier {label}",
  "Private network": "Réseau privé",
  "Via bastion": "Via un bastion",
  "The server refuses the connection key.":
    "Le serveur refuse la clé de connexion.",
  "The bastion refuses the connection.": "Le bastion refuse la connexion.",
  "The received key does not match the verified fingerprint.":
    "La clé reçue ne correspond pas à l’empreinte vérifiée.",
  "The fingerprint must be confirmed.": "L’empreinte doit être confirmée.",
  "The SSH server is unreachable.": "Le serveur SSH est injoignable.",
  "The SSH account cannot run the diagnostic.":
    "Le compte SSH ne peut pas exécuter le diagnostic.",
  "The SSH path is unavailable or outside the allowed network.":
    "Le trajet SSH est indisponible ou hors du réseau autorisé.",
  "The diagnostic was interrupted or its result is incomplete.":
    "Le diagnostic a été interrompu ou son résultat est incomplet.",
  "The verification transfer failed.": "Le transfert de vérification a échoué.",
  "The key was refused.": "La clé a été refusée.",
  "The old key is still accepted by the server.":
    "L’ancienne clé est toujours acceptée par le serveur.",
  "Incomplete diagnostic.": "Diagnostic incomplet.",
  "Preflight is unavailable.": "Le préflight est indisponible.",
  "This action failed.": "Cette action a échoué.",
  "Could not delete the server.": "Impossible de supprimer le serveur.",
  "View prerequisites": "Voir les prérequis",
  "Test connection": "Tester la connexion",
  "SSH connection": "Connexion SSH",
  "SSH status": "État SSH",
  "SFTP transfer": "Transfert SFTP",
  "Last verification": "Dernière vérification",
  Never: "Jamais",
  "Connecting and verifying…": "Connexion et vérification en cours…",
  "Running diagnostic…": "Diagnostic en cours…",
  "Automatic prerequisite installation":
    "Installation automatique des prérequis",
  "The SSH account must be root or have passwordless sudo to install Docker and Compose automatically.":
    "Le compte SSH doit être root ou disposer de sudo sans mot de passe pour installer Docker et Compose automatiquement.",
  "Distribution not supported for automatic installation. Install Docker Engine and Compose manually.":
    "Distribution non prise en charge pour l’installation automatique. Installez Docker Engine et Compose manuellement.",
  "Automatic installation of Docker and Compose failed ({detail}). Check the server repositories and rerun verification.":
    "L’installation automatique de Docker et Compose a échoué ({detail}). Vérifiez les dépôts du serveur puis relancez la vérification.",
  "Automatic installation of Docker and Compose failed. Check the server repositories and rerun verification.":
    "L’installation automatique de Docker et Compose a échoué. Vérifiez les dépôts du serveur puis relancez la vérification.",
  "Docker and Compose installed": "Docker et Compose installés",
  "The prerequisites were installed on the server. Rerun a diagnostic if the versions are not yet visible.":
    "Les prérequis ont été installés sur le serveur. Relancez un diagnostic si les versions ne sont pas encore visibles.",
  "Action failed": "Action impossible",
  "Docker prerequisites": "Prérequis Docker",
  "SSH, SFTP, Docker, and Compose prerequisites are all verified.":
    "Les prérequis SSH, SFTP, Docker et Compose sont vérifiés.",
  "Configure and verify the host key to enable diagnostic actions.":
    "Configurez et vérifiez la clé d’hôte pour activer les actions de diagnostic.",
  Server: "Serveur",
  "The server is reachable, validated, and ready to host resources.":
    "Le serveur est joignable, validé et prêt à héberger des ressources.",
  "System information was collected during the last diagnostic.":
    "Les informations système ont été collectées lors du dernier diagnostic.",
  "Operating system": "Système d’exploitation",
  Processors: "Processeurs",
  Memory: "Mémoire",
  MiB: "Mio",
  "Free disk": "Disque libre",
  Unavailable: "Indisponible",
  Network: "Réseau",
  Empty: "Vide",
  "Listening ports": "Ports en écoute",
  None: "Aucune",
  "Observed containers": "Conteneurs observés",
  "Install Docker Engine and Compose on the server before deploying a service.":
    "Installez Docker Engine et Compose sur le serveur avant de déployer un service.",
  "No system observation available. Run a diagnostic to collect the OS, hardware, and Docker.":
    "Aucune observation système disponible. Lancez un diagnostic pour relever l’OS, le matériel et Docker.",
  "Verify and connect": "Vérifier et connecter",
  "Connect with the public key, approve the host fingerprint on the first successful exchange, and install Docker and Compose if needed (root or sudo required).":
    "Se connecter avec la clé publique, approuver l’empreinte de l’hôte au premier échange réussi et installer Docker et Compose si nécessaire (root ou sudo requis).",
  "Verify a new fingerprint": "Vérifier une nouvelle empreinte",
  "Replace the approved fingerprint after a reinstall or host change.":
    "Remplacer l’empreinte approuvée après une réinstallation ou un changement d’hôte.",
  "Install Docker and Compose": "Installer Docker et Compose",
  "Install or repair Docker Engine and Compose on the server if the SSH account is root or has passwordless sudo.":
    "Installer ou réparer Docker Engine et Compose sur le serveur si le compte SSH est root ou dispose de sudo sans mot de passe.",
  "Rotate SSH key": "Renouveler la clé SSH",
  "Test new key": "Tester la nouvelle clé",
  "Verify old key removal": "Vérifier le retrait de l’ancienne clé",
  "Disable access": "Désactiver l’accès",
  "Suspend diagnostics and start the controlled removal of the panel SSH key on the host.":
    "Suspendre les diagnostics et lancer le retrait contrôlé de la clé SSH du panneau sur l’hôte.",
  "Confirm removal on the server": "Confirmer le retrait sur le serveur",
  "Regenerate access key": "Régénérer la clé d’accès",
  "Generate a new SSH key to reconnect the panel to this server. The new public key must be installed in authorized_keys.":
    "Générer une nouvelle clé SSH pour reconnecter le panneau à ce serveur. La nouvelle clé publique sera à installer dans authorized_keys.",
  "Security and keys": "Sécurité et clés",
  "Copy the panel public key into authorized_keys of the SSH account, then click Verify and connect: the panel approves the host fingerprint on the first successful exchange and installs Docker and Compose if needed. Disabling access suspends diagnostics and starts the controlled removal of the panel SSH key.":
    "Copiez la clé publique du panneau dans authorized_keys du compte SSH, puis cliquez sur Vérifier et connecter : le panneau approuve l’empreinte de l’hôte au premier échange réussi et installe Docker et Compose si nécessaire. Désactiver l’accès suspend les diagnostics et lance le retrait contrôlé de la clé SSH du panneau.",
  "Host key fingerprint": "Empreinte de la clé d’hôte",
  "To verify out of band": "À vérifier hors bande",
  "Panel public key": "Clé publique du panneau",
  "Install this key in": "Installez cette clé dans",
  "of the dedicated account, then click": "du compte dédié, puis cliquez sur",
  ": the panel approves the host fingerprint on the first successful SSH exchange and checks it on every subsequent connection.":
    " : le panneau approuve l’empreinte de l’hôte au premier échange SSH réussi et la contrôle à chaque connexion suivante.",
  "Manual fingerprint verification (advanced)":
    "Vérification manuelle de l’empreinte (avancé)",
  "To pin the fingerprint out of band before any connection, get the host public key and its fingerprint from a trusted console.":
    "Pour épingler l’empreinte hors bande avant toute connexion, obtenez la clé publique d’hôte et son empreinte depuis une console de confiance.",
  "Close input": "Fermer la saisie",
  "Enter an out-of-band verified fingerprint":
    "Saisir une empreinte vérifiée hors bande",
  "New public key to install": "Nouvelle clé publique à installer",
  "The new key works. Remove the old one from the server before completing the rotation.":
    "La nouvelle clé fonctionne. Retirez l’ancienne du serveur avant de terminer la rotation.",
  "Key removal confirmed on the server and secret deleted from the vault. Regenerate an access key to reconnect the panel.":
    "Retrait de la clé confirmé sur le serveur et secret supprimé du coffre. Régénérez une clé d’accès pour reconnecter le panneau.",
  "Server-side removal pending. Remove the key from the dedicated account, then verify its rejection.":
    "Retrait côté serveur en attente. Retirez la clé du compte dédié, puis vérifiez son rejet.",
  "Disable SSH access": "Désactiver l’accès SSH",
  "Upcoming diagnostics will be suspended. The key must then be removed from the SSH account on the server.":
    "Les prochains diagnostics seront suspendus. La clé doit ensuite être retirée du compte SSH sur le serveur.",
  "Confirm disabling": "Confirmer la désactivation",
  "Ed25519 public key read from the server.":
    "Clé publique Ed25519 lue sur le serveur.",
  "Ed25519 host public key": "Clé publique d’hôte Ed25519",
  "Fingerprint obtained from a trusted console.":
    "Empreinte obtenue depuis une console de confiance.",
  "Out-of-band fingerprint": "Empreinte obtenue hors bande",
  "Save fingerprint": "Enregistrer l’empreinte",
  Deletion: "Suppression",
  "Removing this server from the inventory deletes its private key from the vault. Remember to remove the public key from the authorized_keys file on the host. A server that still hosts managed resources cannot be deleted.":
    "Retirer ce serveur de l’inventaire supprime sa clé privée du coffre. Pensez à retirer la clé publique du fichier authorized_keys sur l’hôte. Un serveur qui héberge encore des ressources gérées ne peut pas être supprimé.",
  "Unable to delete": "Suppression impossible",
  "Delete {name}": "Supprimer {name}",
  "This action permanently removes the server, its observations, and its diagnostics from the inventory. Remote resources are not deleted.":
    "Cette action retire définitivement le serveur, ses observations et ses diagnostics de l’inventaire. Les ressources distantes ne sont pas supprimées.",
  "Confirm deletion": "Confirmer la suppression",
  "Delete server": "Supprimer le serveur",
  "{value}%": "{value} %",
  "{value} B/s": "{value} o/s",
  "{value} KB/s": "{value} Ko/s",
  "{value} MB/s": "{value} Mo/s",
  "{label} over the last 50 seconds. Current value: {value}.":
    "{label} sur les 50 dernières secondes. Valeur actuelle : {value}.",
  "Could not read usage.": "Impossible de lire l’utilisation.",
  Usage: "Utilisation",
  "Metrics appear after SSH verification, for operators and administrators.":
    "Les mesures s’affichent après vérification SSH, pour les opérateurs et les administrateurs.",
  "Loading usage": "Chargement de l’utilisation",
  "CPU usage": "Utilisation CPU",
  "Memory usage": "Utilisation mémoire",
  Download: "Téléchargement",
  Upload: "Envoi",
};

export default messages;
