const messages: Record<string, string> = {
  None: "Aucune",
  Unknown: "Inconnue",
  B: "o",
  KB: "Ko",
  MB: "Mo",
  GB: "Go",
  "The operation could not complete.": "L’opération n’a pas pu aboutir.",
  "the “{title}” phase": "la phase « {title} »",
  "the operation": "l’opération",
  "Operation queued.": "Opération mise en file d’attente.",
  "Operation restarted: it has been requeued.":
    "Opération relancée : elle est remise en file d’attente.",
  "Operation stop requested.": "Arrêt de l’opération demandé.",
  "Operator approval required to continue the operation.":
    "Validation par un opérateur requise pour poursuivre l’opération.",
  "Operation running.": "Opération en cours d’exécution.",
  "Operation completed successfully.": "Opération terminée avec succès.",
  "The operation failed: {detail}": "L’opération a échoué : {detail}",
  "The operation failed.": "L’opération a échoué.",
  "Operation canceled.": "Opération annulée.",
  "Operation interrupted: a remote inspection is required.":
    "Opération interrompue : une inspection distante est nécessaire.",
  "Operation waiting for operator action.":
    "Opération en attente d’une action de l’opérateur.",
  "Operation waiting to reconnect to the server.":
    "Opération en attente de reconnexion au serveur.",
  "Operation state updated.": "État de l’opération mis à jour.",
  "New attempt ({attempt}) for {phase}.":
    "Nouvelle tentative ({attempt}) de {phase}.",
  "Starting {phase}.": "Démarrage de {phase}.",
  "“{title}” phase completed.": "Phase « {title} » terminée.",
  "Step completed.": "Étape terminée.",
  "Failure in {phase}: {detail}": "Échec de {phase} : {detail}",
  "Failure in {phase}.": "Échec de {phase}.",
  "Uncertain result for {phase}. A remote inspection is required.":
    "Résultat incertain pour {phase}. Une inspection distante est nécessaire.",
  "Remote inspection paused after several attempts for {phase}. Restart the inspection or stop the operation.":
    "Inspection distante en pause après plusieurs tentatives pour {phase}. Relancez l’inspection ou arrêtez l’opération.",
  "Remote inspection in progress for {phase}.":
    "Inspection distante en cours pour {phase}.",
  "Inspection confirmed: {phase} is complete.":
    "Inspection confirmée : {phase} est terminée.",
  "Inspection confirmed: the observed state matches for {phase}.":
    "Inspection confirmée : l’état observé est conforme pour {phase}.",
  "Inspection confirmed for {phase}.": "Inspection confirmée pour {phase}.",
  "The “{title}” phase": "La phase « {title} »",
  "The step": "L’étape",
  "Inspection confirmed: the action had not been applied. {subject} will be retried.":
    "Inspection confirmée : l’action n’avait pas été appliquée. {subject} sera rejouée.",
  "Inspection: the state does not match yet. {subject} will be checked again.":
    "Inspection : l’état n’est pas encore conforme. {subject} sera vérifiée à nouveau.",
  "Inspection complete: {phase} will be resumed.":
    "Inspection terminée : {phase} va être reprise.",
  "Resource observation complete: state {state}.":
    "Observation de la ressource terminée : état {state}.",
  "Resource observation complete.": "Observation de la ressource terminée.",
  "Operation in progress": "Opération en cours",
  "Step in progress": "Étape en cours",
  "Unable to stop the operation.": "Arrêt de l’opération impossible.",
  "Unable to resume the operation.": "Reprise de l’opération impossible.",
  "Operation timeline": "Timeline de l’opération",
  Operation: "Opération",
  "· {completed}/{total} steps completed":
    "· {completed}/{total} étapes terminées",
  "· Started on {date}": "· Démarrée le {date}",
  "· Finished on {date}": "· Terminée le {date}",
  "Operation interrupted": "Opération interrompue",
  "The operation did not complete": "L’opération n’a pas abouti",
  "Fix the cause shown above, then restart the operation.":
    "Corrigez la cause indiquée ci-dessus, puis relancez l’opération.",
  "Remote inspection in progress": "Inspection distante en cours",
  "The result of a step is uncertain. The worker checks the server's actual state before any resume.":
    "Le résultat d’une étape est incertain. Le worker vérifie l’état réel du serveur avant toute reprise.",
  "Remote inspection required": "Inspection distante requise",
  "Automatic inspection could not complete. Check SSH access to the server, then restart the inspection or stop the operation.":
    "L’inspection automatique n’a pas pu aboutir. Vérifiez l’accès SSH du serveur puis relancez l’inspection, ou arrêtez l’opération.",
  "Stop requested": "Arrêt demandé",
  "The operation stops after the current step. Steps not executed will be skipped.":
    "L’opération s’arrête après l’étape en cours. Les étapes non exécutées seront ignorées.",
  "No steps recorded.": "Aucune étape enregistrée.",
  "Operation progress": "Progression de l’opération",
  "{completed} of {total} steps completed":
    "{completed} étapes sur {total} terminées",
  "Operation log": "Journal de l’opération",
  "Last 200 lines": "200 dernières lignes",
  "{count} line": "{count} ligne",
  "{count} lines": "{count} lignes",
  "Follow log": "Suivre le journal",
  "Copy log": "Copier le journal",
  "Redacted events, with no secrets or raw technical identifiers.":
    "Événements expurgés, sans secret ni identifiant technique brut.",
  "Live stream reconnecting; operation tracking continues automatically.":
    "Flux temps réel en reconnexion ; le suivi de l’opération continue automatiquement.",
  "Loading log…": "Chargement du journal…",
  "Log temporarily unavailable. Operation tracking continues automatically.":
    "Journal momentanément indisponible. Le suivi de l’opération continue automatiquement.",
  "No lines recorded yet.": "Aucune ligne enregistrée pour le moment.",
  "Loading operation…": "Chargement de l’opération…",
  "Action failed": "Action impossible",
  "Restart remote inspection": "Relancer l’inspection distante",
  "Restart inspection": "Relancer l’inspection",
  "Resume operation": "Reprendre l’opération",
  "Stop operation": "Arrêter l’opération",
  "Operation tracking": "Suivi de l’opération",
  Queued: "En attente",
  Running: "En cours",
  "Waiting for connection": "Connexion en attente",
  "Operator approval": "Validation opérateur",
  Succeeded: "Réussi",
  Failed: "Échec",
  Canceled: "Annulé",
  Blocked: "Bloqué",
  Healthy: "Sain",
  Degraded: "Dégradé",
  Unhealthy: "Défaillant",
  "The request is invalid.": "La demande est invalide.",
  "Authentication is required.": "Une authentification est requise.",
  "Your role does not allow this action.":
    "Votre rôle ne permet pas cette action.",
  "A referenced resource could not be found.":
    "Une ressource référencée est introuvable.",
  "A conflict prevents the action: resource modified or operation in progress.":
    "Un conflit empêche l’action : ressource modifiée ou opération en cours.",
  "Too many requests in a short time. Try again in a moment.":
    "Trop de demandes rapprochées. Réessayez dans un instant.",
  "The required service is temporarily unavailable.":
    "Le service requis est momentanément indisponible.",
  "Prerequisites not met: check the target server, Docker and Compose, and the selected ports.":
    "Prérequis non satisfaits : vérifiez le serveur cible, Docker et Compose, ainsi que les ports choisis.",
  "The server is unreachable over SSH. Check its diagnostics.":
    "Le serveur est injoignable en SSH. Vérifiez son diagnostic.",
  "The SSH host key has not been verified on this server yet.":
    "La clé d’hôte SSH n’est pas encore vérifiée sur ce serveur.",
  "The SSH host key has changed: verify the host before continuing.":
    "La clé d’hôte SSH a changé : vérifiez l’hôte avant de continuer.",
  "SSH authentication was refused by the server.":
    "Authentification SSH refusée sur le serveur.",
  "The SSH account does not have the required permissions.":
    "Le compte SSH n’a pas les permissions nécessaires.",
  "The remote state could not be confirmed; an inspection is required.":
    "L’état distant n’a pas pu être confirmé ; une inspection est requise.",
  "A required port is already reserved or in use on the server. Free the port or choose another one.":
    "Un port requis est déjà réservé ou occupé sur le serveur. Libérez le port ou choisissez-en un autre.",
  "etcd quorum lost or insufficient: restore quorum before any failover.":
    "Quorum etcd perdu ou insuffisant : rétablissez le quorum avant toute bascule.",
  "Member roles are ambiguous (multiple primaries or no identifiable primary).":
    "Le rôle des membres est ambigu (plusieurs primaires ou aucun primaire identifiable).",
  "A recent verified backup is required before this change.":
    "Une sauvegarde vérifiée récente est requise avant cette modification.",
  "The plan no longer matches the current generation. Re-run preparation.":
    "Le plan ne correspond plus à la génération actuelle. Relancez la préparation.",
  "This action is not supported by the plan or the target server.":
    "Cette action n’est pas prise en charge par le plan ou le serveur cible.",
  "A certificate or TLS configuration is invalid.":
    "Un certificat ou une configuration TLS est invalide.",
  "Drift was detected between the declared state and the observed state.":
    "Une dérive a été détectée entre l’état déclaré et l’état observé.",
  "Prepare configuration": "Préparer la configuration",
  "Prepare Compose files and service artifacts before transfer.":
    "Préparation des fichiers Compose et des artefacts du service avant transfert.",
  "Validate configuration": "Valider la configuration",
  "Check the Docker Compose configuration on the target server.":
    "Contrôle de la configuration Docker Compose sur le serveur cible.",
  "Deploy service": "Déployer le service",
  "Create or update the service container and isolated network.":
    "Création ou mise à jour du conteneur et du réseau isolé du service.",
  "Verify service": "Vérifier le service",
  "Check the started container and record the actual observation.":
    "Contrôle du conteneur démarré et enregistrement de l’observation réelle.",
  "Remove service": "Retirer le service",
  "Stop containers and remove the service network; volumes are retained.":
    "Arrêt des conteneurs et retrait du réseau du service ; les volumes sont conservés.",
  "Release port": "Libérer le port",
  "Release the reservation of the port published on the server.":
    "Libération de la réservation du port publié sur le serveur.",
  "Prepare files": "Préparer les fichiers",
  "Upload Patroni, etcd, TLS, and pgBackRest configuration to the servers.":
    "Envoi de la configuration Patroni, etcd, TLS et pgBackRest sur les serveurs.",
  "Check files and Docker Compose configuration before startup.":
    "Contrôle des fichiers et de la configuration Docker Compose avant démarrage.",
  "Start nodes": "Démarrer les nœuds",
  "Create containers and start PostgreSQL, Patroni, and etcd services.":
    "Création des conteneurs et démarrage des services PostgreSQL, Patroni et etcd.",
  "Observe cluster": "Observer le cluster",
  "Wait for a single primary, etcd quorum, and streaming replicas.":
    "Attente d’un primaire unique, du quorum etcd et des réplicas en streaming.",
  "Provision databases": "Provisionner les bases",
  "Create declared application roles and databases, then initialize pgBackRest.":
    "Création des rôles et bases applicatives déclarés, puis initialisation de pgBackRest.",
  "Switch over primary": "Basculer le primaire",
  "Planned switchover to the target replica via the native Patroni API.":
    "Switchover planifié vers le réplica cible via l’API Patroni native.",
  "Restart member": "Redémarrer le membre",
  "Controlled restart of the target member via the Patroni API.":
    "Redémarrage contrôlé du membre cible via l’API Patroni.",
  "Apply configuration": "Appliquer la configuration",
  "Validate and apply custom settings, then reload members in a controlled way.":
    "Validation et application des réglages personnalisés, puis rechargement contrôlé des membres.",
  "Reload configuration": "Recharger la configuration",
  "Reload PostgreSQL configuration on all members via the Patroni API.":
    "Rechargement de la configuration PostgreSQL sur tous les membres via l’API Patroni.",
  "Prepare operation": "Préparer l’opération",
  "Initial check of plan parameters.":
    "Vérification initiale des paramètres du plan.",
  "Controlled step": "Étape contrôlée",
  "Technical step executed by the worker according to the plan.":
    "Étape technique exécutée par le worker selon le plan.",
  Server: "Serveur",
  "Access point": "Point d’accès",
  "Backup policy": "Plan de sauvegarde",
  Backup: "Sauvegarde",
  Restore: "Restauration",
  Deployment: "Déploiement",
  "Redis cluster": "Cluster Redis",
  "PostgreSQL cluster": "Cluster PostgreSQL",
  "{name} (retired)": "{name} (retiré)",
  "{name} (deleted)": "{name} (supprimé)",
  "Isolated restore": "Restauration isolée",
  Yes: "Oui",
  No: "Non",
  "Stale SSH observation": "Observation SSH périmée",
  "Low disk space": "Espace disque faible",
  "No primary identified": "Aucun primaire identifié",
  "Ambiguous primary": "Primaire ambigu",
  "Quorum lost": "Quorum perdu",
  "Replication lag": "Retard de réplication",
  "Proxy replica unavailable": "Réplique proxy indisponible",
  "Stale backup": "Sauvegarde ancienne",
  "Failed backup": "Sauvegarde en échec",
  "Stale health observation": "Observation de santé périmée",
  "Failed restore": "Restauration en échec",
  "Worker unavailable": "Worker indisponible",
  "Control alert": "Alerte de contrôle",
  "Threshold: SSH observation missing or expired. The worker collects every 15 s.":
    "Seuil : observation SSH absente ou expirée. Le worker collecte toutes les 15 s.",
  "Threshold: less than 1,024 MiB available on the server.":
    "Seuil : moins de 1 024 MiB disponibles sur le serveur.",
  "Threshold: exactly one member in the primary role is expected.":
    "Seuil : exactement un membre en rôle primaire est attendu.",
  "Threshold: more than one member is in the primary role.":
    "Seuil : plus d’un membre est en rôle primaire.",
  "etcd (PostgreSQL) or Sentinel (Redis) quorum lost: failover is no longer guaranteed.":
    "Quorum etcd (PostgreSQL) ou Sentinel (Redis) perdu : la bascule n’est plus garantie.",
  "Threshold: maximum lag exceeds maximumLagOnFailoverBytes defined in the plan.":
    "Seuil : retard maximal au-delà de maximumLagOnFailoverBytes défini dans le plan.",
  "Threshold: replica unhealthy, or health observed more than 30 s ago.":
    "Seuil : réplique non saine, ou santé observée il y a plus de 30 s.",
  "Threshold: no verified backup for more than 2 schedule intervals.":
    "Seuil : aucune sauvegarde vérifiée depuis plus de 2 intervalles de planification.",
  "Threshold: the policy's latest backup run failed.":
    "Seuil : le dernier run de sauvegarde de la politique est en échec.",
  "Threshold: health observation older than 60 s; state is not reported healthy.":
    "Seuil : observation de santé vieille de plus de 60 s ; l’état n’est pas déclaré sain.",
  "An isolated restore failed; check the linked backup run.":
    "Une restauration isolée a échoué ; consultez le run de sauvegarde lié.",
  "Threshold: no worker heartbeat for more than 20 s.":
    "Seuil : aucun signe de vie du worker depuis plus de 20 s.",
  "Operational control alert.": "Alerte de contrôle opérationnel.",
  "Backup run": "Run de sauvegarde",
  "Available disk (MiB)": "Disque disponible (MiB)",
  "Threshold (MiB)": "Seuil (MiB)",
  "Threshold (seconds)": "Seuil (secondes)",
  "Threshold (hours)": "Seuil (heures)",
  "Maximum lag (bytes)": "Retard maximal (octets)",
  "Threshold (bytes)": "Seuil (octets)",
  "Heartbeat age (seconds)": "Âge du battement (secondes)",
  "Observed at": "Observé le",
  "Expires at": "Expire le",
  "Checked at": "Contrôlé le",
  Status: "Statut",
  Schedule: "Planification",
  Baseline: "Référence de calcul",
  "Last verified backup": "Dernière sauvegarde vérifiée",
  "Finished at": "Terminé le",
  "Detected primaries": "Primaires détectés",
  "Expected primaries": "Primaires attendus",
  "Primary members": "Membres primaires",
  "Healthy etcd members": "Membres etcd sains",
  "Healthy sentinels": "Sentinels sains",
  "Expected replicas": "Répliques attendues",
  "Healthy replicas": "Répliques saines",
  "Affected replicas": "Répliques en cause",
  Address: "Adresse",
  Health: "Santé",
  "Stale observation": "Observation périmée",
  "SSH freshness": "Fraîcheur SSH",
  "Available disk": "Disque disponible",
  "Cluster health": "Santé du cluster",
  "Time since last backup": "Âge de la dernière sauvegarde",
  "Last successful backup": "Dernière sauvegarde réussie",
  "Last backup status": "État de la dernière sauvegarde",
  "Worker heartbeat age": "Âge du heartbeat worker",
  "Queued operations": "Opérations en file",
  "Queued backups": "Sauvegardes en file",
  "Queued data tasks": "Tâches de données en file",
  "CPU usage": "Utilisation CPU",
  "Memory used": "Mémoire utilisée",
  "Connected clients": "Clients connectés",
  Never: "Jamais",
  Stale: "Périmée",
  "Up to date": "À jour",
  "{value} d": "{value} j",
  "This action is unavailable.": "Cette action est indisponible.",
  Select: "Sélectionner",
  "Change over 24 hours: {count} points, from {first} to {last}":
    "Évolution sur 24 heures : {count} points, de {first} à {last}",
  "Minimum {min} · maximum {max} · first {first} · last {last}":
    "Minimum {min} · maximum {max} · premier {first} · dernier {last}",
  "Cluster management unavailable.": "Gestion du cluster indisponible.",
  "Monitoring unavailable.": "Supervision indisponible.",
  "History unavailable.": "Historique indisponible.",
  "Loading failed.": "Chargement impossible.",
  "Action failed.": "Action impossible.",
  "1 alert": "1 alerte",
  "{count} alerts": "{count} alertes",
  "1 open": "1 ouverte",
  "{count} open": "{count} ouvertes",
  "1 critical open": "1 critique ouverte",
  "{count} critical open": "{count} critiques ouvertes",
  "1 acknowledged": "1 acquittée",
  "{count} acknowledged": "{count} acquittées",
  "1 snoozed": "1 silencieuse",
  "{count} snoozed": "{count} silencieuses",
  snoozed: "silencée",
  "1 alert shown": "1 alerte affichée",
  "{count} alerts shown": "{count} alertes affichées",
  "1 series": "1 série",
  "{count} series": "{count} séries",
  "1 shown": "1 affichée",
  "{count} shown": "{count} affichées",
  "Cluster management unavailable": "Gestion du cluster indisponible",
  "Monitoring unavailable": "Supervision indisponible",
  Refresh: "Actualiser",
  "Updated at {time}": "Mis à jour à {time}",
  "Loading…": "Chargement…",
  " · refresh paused": " · rafraîchissement en pause",
  " · refresh every 5 s": " · rafraîchissement toutes les 5 s",
  Resume: "Reprendre",
  "Healthy clusters": "Clusters sains",
  "Supervised PostgreSQL HA and Redis HA":
    "PostgreSQL HA et Redis HA supervisés",
  "Open critical alerts": "Critiques ouvertes",
  "{count} total": "{count} au total",
  "open alert": "alerte ouverte",
  "open alerts": "alertes ouvertes",
  "Backups needing attention": "Sauvegardes à traiter",
  "Open backups": "Ouvrir les sauvegardes",
  "Worker heartbeat": "Battement du worker",
  "Alert threshold: 20 s": "Seuil d’alerte : 20 s",
  Alerts: "Alertes",
  Metrics: "Mesures",
  "Loading alerts": "Chargement des alertes",
  "Loading alerts…": "Chargement des alertes…",
  "No alerts": "Aucune alerte",
  "No open or historical alerts for this workspace.":
    "Aucune alerte ouverte ou historique pour cet espace.",
  "Search · alerts": "Rechercher · les alertes",
  "Search for a rule, message, or resource":
    "Rechercher une règle, un message, une ressource",
  "Filter by status": "Filtrer par statut",
  "All statuses": "Tous les statuts",
  Open: "Ouverte",
  Acknowledged: "Acquittée",
  Resolved: "Résolue",
  "Filter by severity": "Filtrer par gravité",
  "All severities": "Toutes les gravités",
  Critical: "Critique",
  Warnings: "Avertissements",
  Info: "Informations",
  "Filter by period": "Filtrer par période",
  "All periods": "Toutes périodes",
  "Last 24 h": "Dernières 24 h",
  "Last 7 days": "7 derniers jours",
  "Last 30 days": "30 derniers jours",
  "1 alert acknowledged.": "1 alerte acquittée.",
  "{count} alerts acknowledged.": "{count} alertes acquittées.",
  "Confirm acknowledgment ({count})": "Confirmer l’acquittement ({count})",
  "Acknowledge all ({count})": "Tout acquitter ({count})",
  "No results": "Aucun résultat",
  "Try another rule, status, or severity.":
    "Essayez une autre règle, un autre statut ou une autre gravité.",
  "First observed {date}": "Première observation {date}",
  "last {date}": "dernière {date}",
  "acknowledged {date}": "acquittée {date}",
  "resolved {date}": "résolue {date}",
  "Snoozed until {date}": "Silencée jusqu’à {date}",
  "Details ({count})": "Détails ({count})",
  Acknowledge: "Acquitter",
  "Alert snoozed for 1 hour.": "Alerte silencieuse pendant 1 heure.",
  "Snooze 1 h": "Silencer 1 h",
  "Alert snoozed for 24 hours.": "Alerte silencieuse pendant 24 heures.",
  "Snooze 24 h": "Silencer 24 h",
  Resolve: "Résoudre",
  "Loading metrics": "Chargement des métriques",
  "Loading metrics…": "Chargement des métriques…",
  "No metrics": "Aucune métrique",
  "No metrics collected yet.": "Aucune métrique collectée pour le moment.",
  "Search · metrics": "Rechercher · les mesures",
  "Search for a resource, metric, or unit":
    "Rechercher une ressource, une métrique, une unité",
  "Filter by resource type": "Filtrer par type de ressource",
  "All types": "Tous les types",
  "History · {label}": "Historique · {label}",
  "{resource} · {metric} · last 24 hours":
    "{resource} · {metric} · 24 dernières heures",
  Close: "Fermer",
  "Loading history…": "Chargement de l’historique…",
  "No samples over the last 24 hours.":
    "Aucun échantillon sur les 24 dernières heures.",
  "Try another resource, metric, or type.":
    "Essayez une autre ressource, une autre métrique ou un autre type.",
  Resource: "Ressource",
  Metric: "Métrique",
  Value: "Valeur",
  History: "Historique",
  "Choose a cluster": "Choisir un cluster",
  "Select the PostgreSQL or Redis cluster to manage.":
    "Sélectionnez le cluster PostgreSQL ou Redis à administrer.",
  "Select a cluster": "Sélectionner un cluster",
  Pending: "En attente",
  "Awaiting admin approval": "En attente d’approbation admin",
  "Approved, task queued": "Approuvée, tâche en file",
  "Purge in progress": "Purge en cours",
  "Volumes purged": "Volumes purgés",
  "Purge failed": "Purge impossible",
  "Replace a quorum member": "Remplacer un membre du quorum",
  "Replaces an etcd or Sentinel voter with a verified learner/config on another server. Requires a recent verified backup, the other two voters healthy, and the exact cluster name. Volumes are retained; no quorum change through a plan.":
    "Remplace un votant etcd ou Sentinel par un learner/config vérifiée sur un autre serveur. Exige une sauvegarde vérifiée récente, les deux autres votants sains et le nom exact du cluster. Les volumes restent conservés ; aucun changement de quorum via plan.",
  "Voting member to replace": "Votant à remplacer",
  "Replacement server": "Serveur de remplacement",
  "Quorum member replacement confirmation":
    "Confirmation de remplacement du votant",
  "Enter {name}": "Saisir {name}",
  "Member replacement queued.": "Remplacement de votant mis en file.",
  "Replace member": "Remplacer le votant",
  "Purge retained volumes": "Purger les volumes retenus",
  "Irreversible action: permanently deletes the volumes of the retired cluster. Requires a recent verified backup and administrator re-authentication. No volume from another cluster is touched.":
    "Action irréversible : supprime définitivement les volumes du cluster déjà retiré. Exige une sauvegarde vérifiée récente et une réauthentification administrateur. Aucun volume d’un autre cluster n’est touché.",
  "The cluster must first be retired; its volumes are retained until purge.":
    "Le cluster doit d’abord être retiré ; ses volumes restent conservés en attendant la purge.",
  "Password for purge request": "Mot de passe pour demande de purge",
  "Administrator password": "Mot de passe administrateur",
  "Volume purge confirmation": "Confirmation de purge des volumes",
  "Volume purge started; the task runs in the background.":
    "Purge des volumes lancée ; la tâche s’exécute en arrière-plan.",
  "Purge volumes": "Purger les volumes",
  "Purge requests": "Demandes de purge",
  "Request {id}": "Demande {id}",
  "1 approval": "1 approbation",
  "{count} approvals": "{count} approbations",
  "expires {date}": "expire {date}",
  "Approval password {id}": "Mot de passe d’approbation {id}",
  "Your administrator password": "Votre mot de passe administrateur",
  "Approval confirmation {id}": "Confirmation d’approbation {id}",
  "Approval recorded; the purge will start.":
    "Approbation enregistrée ; la purge va démarrer.",
  "Approve purge": "Approuver la purge",
  "Retire cluster": "Retirer le cluster",
  "Stops the controlled containers and retains all volumes. Requires a recent verified backup, no active access point, and the exact cluster name. No volume purge is included.":
    "Arrête les conteneurs contrôlés et conserve tous les volumes. Exige une sauvegarde vérifiée récente, aucun point d’accès actif et le nom exact du cluster. Aucune purge de volume n’est incluse.",
  "Cluster retirement confirmation": "Confirmation de retrait du cluster",
  "Cluster retirement pending. Volumes will be retained.":
    "Retrait du cluster en attente. Les volumes seront conservés.",
  "Recent cluster activity": "Activité récente du cluster",
  "No tasks.": "Aucune tâche.",
  Task: "Tâche",
  Error: "Erreur",
  "Alerts and metrics for supervised clusters. Cluster management remains available from its detail page.":
    "Alertes et mesures des clusters supervisés. La gestion d’un cluster reste accessible depuis sa fiche.",
  Monitoring: "Supervision",
  "Monitoring sections": "Sections de supervision",
};

export default messages;
