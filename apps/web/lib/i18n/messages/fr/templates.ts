const messages: Record<string, string> = {
  "HTTP, TCP, and status page monitoring":
    "Supervision HTTP, TCP et pages de statut",
  "Monitors exposed services and databases with HTTP, TCP, DNS, or ping probes, then publishes status pages and notifications.":
    "Surveille les services exposés et les bases de données via des sondes HTTP, TCP, DNS ou ping, puis publie des pages de statut et des notifications.",
  "Stores the SQLite database, probes, notifications, and check history.":
    "Conserve la base SQLite, les sondes, les notifications et l’historique des vérifications.",
  "HTTP, TCP, DNS, and ping probes": "Sondes HTTP, TCP, DNS et ping",
  "Public or private status pages": "Pages de statut publiques ou privées",
  "Configurable notifications": "Notifications configurables",
  "The admin interface has no built-in authentication: keep the port bound to loopback and protect access with an SSH tunnel or authenticated reverse proxy.":
    "L’interface d’administration n’a pas d’authentification intégrée : gardez le port en boucle locale et protégez l’accès par tunnel SSH ou reverse proxy authentifié.",
  "Lightweight web console for PostgreSQL and other databases":
    "Console web légère pour PostgreSQL et autres bases",
  "Single-container admin interface for exploring schemas, running queries, and exporting PostgreSQL, MySQL, SQLite, or MariaDB data.":
    "Interface d’administration tenant en un seul conteneur, pour explorer les schémas, exécuter des requêtes et exporter des données PostgreSQL, MySQL, SQLite ou MariaDB.",
  "No configuration database required": "Aucune base de configuration requise",
  "Multi-engine, including PostgreSQL": "Multi-moteurs dont PostgreSQL",
  "Stateless container": "Conteneur sans état",
  "Adminer has no authentication of its own: never expose the port publicly without an authenticated reverse proxy or SSH tunnel.":
    "Adminer n’a pas d’authentification propre : n’exposez jamais le port publiquement sans reverse proxy authentifié ou tunnel SSH.",
  "Database credentials are entered in the Adminer interface and are not stored by Pontria.":
    "Les identifiants de base de données sont saisis dans l’interface Adminer et ne sont pas stockés par Pontria.",
  "Full-featured PostgreSQL administration console":
    "Console d’administration PostgreSQL complète",
  "Rich interface to manage PostgreSQL servers: object browser, SQL editor, backups, restores, and session monitoring.":
    "Interface riche pour gérer les serveurs PostgreSQL : exploration des objets, éditeur SQL, sauvegardes, restaurations et suivi des sessions.",
  "Stores pgAdmin configuration, registered servers, and sessions.":
    "Conserve la configuration pgAdmin, les serveurs enregistrés et les sessions.",
  "SQL editor and full object browser": "Éditeur SQL et exploration complète",
  "Persistent volume for registered servers":
    "Volume persistant pour les serveurs enregistrés",
  "Loopback port by default": "Port boucle locale par défaut",
  "Keep the administrator password you entered or generated: Pontria does not display it again after deployment.":
    "Conservez le mot de passe administrateur saisi ou généré : Pontria ne le réaffiche pas après le déploiement.",
  "pgAdmin does not preconfigure any PostgreSQL server; add the connection from the interface using an address reachable from the host.":
    "pgAdmin ne préconfigure aucun serveur PostgreSQL ; ajoutez la connexion depuis l’interface avec une adresse joignable depuis l’hôte.",
  "Administrator email": "E-mail administrateur",
  "Sign-in address for the initial pgAdmin administrator account.":
    "Adresse de connexion au compte administrateur initial de pgAdmin.",
  "Administrator password": "Mot de passe administrateur",
  "Initial pgAdmin account password. It is encrypted in Pontria and never displayed again after creation.":
    "Mot de passe initial du compte pgAdmin. Il est chiffré dans Pontria et n’est plus réaffiché après création.",
  "Minimalist PostgreSQL web browser": "Explorateur PostgreSQL web minimaliste",
  "Lightweight PostgreSQL client to browse tables, run SQL queries, and export results as CSV, JSON, or XML.":
    "Client PostgreSQL léger pour parcourir les tables, exécuter des requêtes SQL et exporter les résultats en CSV, JSON ou XML.",
  "SQL queries and CSV/JSON/XML export": "Requêtes SQL et export CSV/JSON/XML",
  "Query history and bookmarks": "Historique et signets de requêtes",
  "No persistent volume": "Sans volume persistant",
  "The PostgreSQL URL contains credentials: it is encrypted in Pontria and sent to the node only to generate the local Compose file (mode 0600).":
    "L’URL PostgreSQL contient des identifiants : elle est chiffrée dans Pontria et transmise au nœud uniquement pour générer le fichier Compose local (mode 0600).",
  "pgweb has no default user account: keep the port bound to loopback and protect access with an SSH tunnel or authenticated reverse proxy.":
    "pgweb n’a pas de compte utilisateur par défaut : gardez le port en boucle locale et protégez l’accès par tunnel SSH ou reverse proxy authentifié.",
  "PostgreSQL URL": "URL PostgreSQL",
  "Full connection string, for example postgres://user:password@host:5432/db?sslmode=require. Stored encrypted.":
    "Chaîne de connexion complète, par exemple postgres://utilisateur:motdepasse@hote:5432/base?sslmode=require. Stockée chiffrée.",
  "Multiple sessions": "Sessions multiples",
  "Enables multiple simultaneous connections in pgweb (1) or a single locked session (0).":
    "Active plusieurs connexions simultanées dans pgweb (1) ou une seule session verrouillée (0).",
  "Push notifications and webhooks for your alerts":
    "Notifications push et webhooks pour vos alertes",
  "Self-hosted notification server with REST and WebSocket APIs to receive Pontria alerts or events from your services.":
    "Serveur de notifications auto-hébergé avec API REST et WebSocket, pour recevoir les alertes Pontria ou les événements de vos services.",
  "Stores the SQLite database, applications, clients, and messages.":
    "Conserve la base SQLite, les applications, les clients et les messages.",
  "REST API, WebSocket, and mobile apps":
    "API REST, WebSocket et applications mobiles",
  "Administrator account initialized by environment variables":
    "Compte administrateur initialisé par variables",
  "Persistent volume for messages": "Volume persistant pour les messages",
  "To send notifications from outside, publish the API behind a TLS reverse proxy or VPN rather than on the default port.":
    "Pour envoyer des notifications depuis l’extérieur, publiez l’API derrière un reverse proxy TLS ou un VPN plutôt que sur le port par défaut.",
  "Administrator user": "Utilisateur administrateur",
  "Name of the administrator account created on first start.":
    "Nom du compte administrateur créé au premier démarrage.",
  "Initial administrator account password. It is encrypted in Pontria and never displayed again after creation.":
    "Mot de passe initial du compte administrateur. Il est chiffré dans Pontria et n’est plus réaffiché après création.",
  "Open registrations": "Inscriptions ouvertes",
  "Allows free account creation from the interface. Disabled by default.":
    "Autorise la création libre de comptes depuis l’interface. Désactivé par défaut.",
  "PostgreSQL, MySQL, and MongoDB backups with a web interface":
    "Sauvegardes PostgreSQL, MySQL et MongoDB avec interface",
  "Logical, physical, and WAL backups with scheduling, encryption, S3/FTP/SFTP storage, real restore verification, and notifications.":
    "Sauvegardes logiques, physiques et WAL avec planification, chiffrement, dépôts S3/FTP/SFTP, vérification par restauration réelle et notifications.",
  "Stores the internal Databasus database, master key, and backup configuration.":
    "Conserve la base interne Databasus, la clé maître et la configuration des sauvegardes.",
  "PostgreSQL, MySQL, MariaDB, MongoDB, and SQLite":
    "PostgreSQL, MySQL, MariaDB, MongoDB et SQLite",
  "Backup verification through real restores":
    "Vérification des sauvegardes par restauration réelle",
  "Local storage, S3, FTP/SFTP, and notifications":
    "Dépôts locaux, S3, FTP/SFTP et notifications",
  "Create the first administrator account immediately after startup: the first registered user administers the instance.":
    "Créez le premier compte administrateur immédiatement après le démarrage : le premier inscrit administre l’instance.",
  "Download and keep the Databasus master key off the server: without it, encrypted backups cannot be recovered.":
    "Téléchargez et conservez la clé maître Databasus hors du serveur : sans elle, les sauvegardes chiffrées sont irrécupérables.",
  "The container bundles PostgreSQL and verification binaries: plan enough disk space for the volume.":
    "Le conteneur embarque PostgreSQL et les binaires de vérification : prévoyez de l’espace disque pour le volume.",
  "postgres://app:…@internal.db:5432/app?sslmode=require":
    "postgres://app:…@db.interne:5432/app?sslmode=require",
};

export default messages;
