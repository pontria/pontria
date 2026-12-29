const messages: Record<string, string> = {
  "Manage your workspace name and preferences.":
    "Gérez le nom et les préférences de votre espace.",
  Workspace: "Espace de travail",
  "The name is shared by all members of this Control Plane.":
    "Le nom est partagé par tous les membres de ce Control Plane.",
  "S3 configuration": "Configuration S3",
  "S3 storage used by backups. Each policy then chooses local, S3, or both.":
    "Accès S3 utilisé par les sauvegardes. Chaque plan choisit ensuite local, S3 ou les deux.",
  "Email alerts": "Alertes par e-mail",
  "Monitoring alert notifications via self-hosted SMTP or the Resend API.":
    "Notifications des alertes de supervision par SMTP auto-hébergé ou via l’API Resend.",
  "Settings saved.": "Réglages enregistrés.",
  "Saving failed. Please try again.": "L’enregistrement a échoué. Réessayez.",
  "This name appears in the navigation and breadcrumb.":
    "Ce nom apparaît dans la navigation et le fil d’Ariane.",
  "Use a short name that workspace members will recognize.":
    "Utilisez un nom court et reconnaissable par les membres de l’espace.",
  "Language displayed in the panel for all members.":
    "Langue affichée dans le panneau pour tous les membres.",
  "Interface language": "Langue de l’interface",
  Save: "Enregistrer",
  "Update your name, email address, and password.":
    "Modifiez votre nom, votre adresse e-mail et votre mot de passe.",
  "Profile saved.": "Profil enregistré.",
  "Saving the profile failed. Please try again.":
    "L’enregistrement du profil a échoué. Réessayez.",
  "The two passwords do not match.":
    "Les deux mots de passe ne correspondent pas.",
  "The new password must be at least 12 characters long.":
    "Le nouveau mot de passe doit comporter au moins 12 caractères.",
  "Password changed.": "Mot de passe modifié.",
  "Password changed. 1 other session signed out.":
    "Mot de passe modifié. 1 autre session déconnectée.",
  "Password changed. {count} other sessions signed out.":
    "Mot de passe modifié. {count} autres sessions déconnectées.",
  "Changing the password failed. Please try again.":
    "La modification du mot de passe a échoué. Réessayez.",
  "Personal information": "Informations personnelles",
  "Workspace {name}": "Espace {name}",
  "Member since {date}": "Membre depuis le {date}",
  "Full name": "Nom complet",
  "Name displayed in the sidebar and member list.":
    "Nom affiché dans la barre latérale et la liste des membres.",
  "Used as the sign-in identifier. One address per account.":
    "Sert d’identifiant de connexion. Une seule adresse par compte.",
  "Unable to save": "Enregistrement impossible",
  "Save profile": "Enregistrer le profil",
  "The new password must be at least 12 characters long. Your other active sessions will be signed out after the change.":
    "Le nouveau mot de passe doit comporter au moins 12 caractères. Vos autres sessions actives seront déconnectées après la modification.",
  "Current password": "Mot de passe actuel",
  "At least 12 characters.": "Au moins 12 caractères.",
  "New password": "Nouveau mot de passe",
  "Confirm new password": "Confirmation du nouveau mot de passe",
  "Unable to change": "Modification impossible",
  "Change password": "Modifier le mot de passe",
  "This account does not use a local password.":
    "Ce compte n’utilise pas de mot de passe local.",
  "View the workspace, resources, and monitoring":
    "Consulter l’espace, les ressources et la supervision",
  "Change the workspace name and settings":
    "Modifier le nom et les réglages de l’espace",
  "List members and view their roles":
    "Lister les membres et consulter leurs rôles",
  "Add a member, change their role, or remove them from the workspace":
    "Ajouter un membre, modifier son rôle ou le retirer de l’espace",
  "Add, configure, and remove servers":
    "Ajouter, configurer et retirer des serveurs",
  "Run diagnostics and SSH inventory":
    "Lancer les diagnostics et l’inventaire SSH",
  "Create and edit networks": "Créer et modifier les réseaux",
  "Manage deployments, clusters, access, exposures, and backups":
    "Gérer les déploiements, clusters, accès, expositions et sauvegardes",
  "Create and apply plans, cancel operations, and acknowledge alerts":
    "Créer et appliquer les plans, annuler les opérations et acquitter les alertes",
  Administrator: "Administrateur",
  Operator: "Opérateur",
  Viewer: "Lecteur",
  "Manages the workspace: members, servers, networks, deployments, operations, and settings.":
    "Administre l’espace : membres, serveurs, réseaux, déploiements, opérations et réglages.",
  "Views resources and runs authorized operations, diagnostics, and alerts.":
    "Consulte les ressources et pilote les opérations autorisées, les diagnostics et les alertes.",
  "Views the workspace, resources, and monitoring without taking action.":
    "Consulte l’espace, les ressources et la supervision sans lancer d’action.",
  "All roles": "Tous les rôles",
  "Creating the member failed. Please try again.":
    "La création du membre a échoué. Réessayez.",
  "Name displayed in the member list and sidebar.":
    "Nom affiché dans la liste des membres et la barre latérale.",
  "Email address": "Adresse e-mail",
  "camille@example.com": "camille@exemple.fr",
  "{description} The role can be changed later.":
    "{description} Le rôle pourra être modifié plus tard.",
  Role: "Rôle",
  "Initial password": "Mot de passe initial",
  "Share these credentials with the member over a secure channel. They can sign in immediately with this password.":
    "Communiquez ces identifiants au membre par un canal sûr. Il pourra se connecter immédiatement avec ce mot de passe.",
  "Unable to create": "Création impossible",
  "Create member": "Créer le membre",
  Cancel: "Annuler",
  "{name} was added as {role}.": "{name} a été ajouté comme {role}.",
  "Role for {name} updated: {role}.": "Rôle de {name} mis à jour : {role}.",
  "The role could not be changed.": "Le rôle n’a pas pu être modifié.",
  "{name} was removed from the workspace.": "{name} a été retiré de l’espace.",
  "The member could not be removed.": "Le membre n’a pas pu être retiré.",
  "Close form": "Fermer le formulaire",
  "Add member": "Ajouter un membre",
  "Manage your workspace members and the permissions granted to each role.":
    "Gérez les membres de votre espace et les droits accordés à chaque rôle.",
  Users: "Utilisateurs",
  Members: "Membres",
  "Accounts linked to this workspace.": "Comptes rattachés à cet espace.",
  "New member": "Nouveau membre",
  "Remove member": "Retirer un membre",
  "Remove {name} from the workspace?": "Retirer {name} de l’espace ?",
  "Their account and sessions are deleted immediately. This action is irreversible; the audit log is kept.":
    "Son compte et ses sessions sont supprimés immédiatement. Cette action est irréversible ; l’historique d’audit est conservé.",
  "Enter “{email}” to confirm removal.":
    "Saisissez « {email} » pour confirmer le retrait.",
  "Confirmation email address": "Adresse e-mail de confirmation",
  "Remove permanently": "Retirer définitivement",
  "Action failed": "Action impossible",
  "{count} member linked to this workspace.":
    "{count} membre rattaché à cet espace.",
  "{count} members linked to this workspace.":
    "{count} membres rattachés à cet espace.",
  "Search for a member": "Rechercher un membre",
  "Name, email, or role": "Nom, e-mail ou rôle",
  "Filter by role": "Filtrer par rôle",
  "Workspace members": "Membres de l’espace",
  Name: "Nom",
  "Member since": "Membre depuis",
  You: "Vous",
  "Role for {name}": "Rôle de {name}",
  "Current account": "Compte courant",
  "Remove {name}": "Retirer {name}",
  Remove: "Retirer",
  "No results": "Aucun résultat",
  "Try another name, address, or role.":
    "Essayez un autre nom, une autre adresse ou un autre rôle.",
  "Roles and permissions": "Rôles et permissions",
  "Each member has a single role. Permissions are enforced by the server on every request.":
    "Chaque membre dispose d’un seul rôle. Les permissions sont contrôlées par le serveur pour chaque requête.",
  Allowed: "Autorisé",
  "Not allowed": "Non autorisé",
  "Only administrators can view and manage members. A workspace always keeps at least one administrator.":
    "Seuls les administrateurs peuvent consulter et gérer les membres. Un espace conserve toujours au moins un administrateur.",
  "Storage configuration unavailable.":
    "Configuration du stockage indisponible.",
  "Saved. Syncing {count} PostgreSQL cluster.":
    "Enregistré. Synchronisation de {count} cluster PostgreSQL en cours.",
  "Saved. Syncing {count} PostgreSQL clusters.":
    "Enregistré. Synchronisation de {count} clusters PostgreSQL en cours.",
  "Saved.": "Enregistré.",
  "S3 configured": "S3 configuré",
  "S3 not configured": "S3 non configuré",
  Endpoint: "Point de terminaison",
  Region: "Région",
  "Access key": "Clé d’accès",
  "Secret key": "Clé secrète",
  "Leave the secret key empty to keep the stored one.":
    "Laissez la clé secrète vide pour conserver celle enregistrée.",
  "CA certificate (optional)": "Certificat CA (optionnel)",
  "S3 CA certificate": "Certificat CA S3",
  "Email alert configuration unavailable.":
    "Configuration des alertes e-mail indisponible.",
  "Saved. New alerts will be sent by email.":
    "Enregistré. Les nouvelles alertes seront envoyées par e-mail.",
  "Saved. Email notifications are disabled.":
    "Enregistré. Les notifications par e-mail sont désactivées.",
  "Test email sent via {provider}.": "E-mail de test envoyé via {provider}.",
  "The test email could not be sent.":
    "L’e-mail de test n’a pas pu être envoyé.",
  "Alert emails enabled": "E-mails d’alerte activés",
  "Configured, disabled": "Configuré, désactivé",
  "Not configured": "Non configuré",
  "An email is sent for each new alert, severity escalation, reopening after resolution, or end of silence, based on the minimum severity. Acknowledged, resolved, or silenced alerts are not resent. Saving with the option enabled marks already open alerts as known.":
    "Un e-mail est envoyé à chaque nouvelle alerte, escalade de gravité, réouverture après résolution ou fin de silence, selon la gravité minimale. Les alertes acquittées, résolues ou silencieuses ne sont pas renvoyées. Enregistrer avec l’option activée marque les alertes déjà ouvertes comme connues.",
  "Enable email notifications": "Activer les notifications par e-mail",
  Provider: "Fournisseur",
  "SMTP (self-hosted)": "SMTP (auto-hébergé)",
  "Minimum severity": "Gravité minimale",
  Warning: "Avertissement",
  Critical: "Critique",
  Recipients: "Destinataires",
  "ops@example.com, on-call@example.com":
    "ops@example.com, astreinte@example.com",
  "Sender (address)": "Expéditeur (adresse)",
  "Sender (name)": "Expéditeur (nom)",
  "SMTP server": "Serveur SMTP",
  "TLS security": "Sécurité TLS",
  "Implicit TLS (465)": "TLS implicite (465)",
  "None (internal network)": "Aucune (réseau interne)",
  "SMTP username": "Utilisateur SMTP",
  Optional: "Optionnel",
  "SMTP password": "Mot de passe SMTP",
  Password: "Mot de passe",
  "Verify the SMTP server TLS certificate":
    "Vérifier le certificat TLS du serveur SMTP",
  "Leave the password empty to keep the stored one.":
    "Laissez le mot de passe vide pour conserver celui enregistré.",
  "Resend API key": "Clé API Resend",
  "Leave the key empty to keep the stored one. The sender address domain must be verified in Resend.":
    "Laissez la clé vide pour conserver celle enregistrée. Le domaine de l’adresse d’expéditeur doit être vérifié dans Resend.",
  "Send test email": "Envoyer un e-mail de test",
  "Recent deliveries ({count})": "Derniers envois ({count})",
  Sent: "Envoyé",
  Failed: "Échec",
  Alert: "Alerte",
};

export default messages;
