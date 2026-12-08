# MONOREPO EXTEND

Use these rules when adding applications or third-party services, or extending deployment in an existing monorepo.

## Applications and services

- Place each new application or third-party service in its own directory within the corresponding directory.

## Deployment and environment

- Add configuration shared across environments to the base Compose file. Add environment-specific configuration to the corresponding Compose extensions.
- Add shared settings to the common env template and environment-specific settings to the corresponding env templates.
- Update the matching `.local` copies with the new settings, preserving existing local values. If a local copy is missing, create it from its tracked template.
