# Worker

The TypeScript process maintains Control Plane readiness, observes hosts and executes remote operations over OpenSSH and SFTP. On every startup it marks interrupted diagnostics and steps before taking on new work. Leases, fencing and resume-after-inspection prevent replaying a mutation whose effect remains unknown.
