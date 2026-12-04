param environmentName string
param location string
param acsDataLocation string
param tags object

@description('Placeholder image used until `azd deploy` pushes the real one.')
param image string = 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'

@description('Mount an Azure Files share at /data for SQLite. Requires storage shared-key access and network reachability; subscriptions whose policy blocks those must keep this false (data then lives on the container disk and is lost on restart).')
param useAzureFiles bool = false

var token = toLower(uniqueString(subscription().id, environmentName, location))
var appName = 'ca-quizzy-${token}'
var acrPullRole = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var emailOwnerRole = '09976791-48a7-449e-bb21-39d1a415f350' // Communication and Email Service Owner

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: 'log-${token}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${token}'
  location: location
  tags: tags
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'cr${token}'
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, identity.id, acrPullRole)
  scope: registry
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRole)
  }
}

// ---- Persistent SQLite storage (Azure Files) ----
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = if (useAzureFiles) {
  name: 'st${token}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
}

resource fileService 'Microsoft.Storage/storageAccounts/fileServices@2023-05-01' = if (useAzureFiles) {
  parent: storage
  name: 'default'
}

resource share 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-05-01' = if (useAzureFiles) {
  parent: fileService
  name: 'quizzy-data'
  properties: { shareQuota: 5, enabledProtocols: 'SMB' }
}

// ---- Email (Azure Communication Services) ----
resource emailService 'Microsoft.Communication/emailServices@2023-04-01' = {
  name: 'email-${token}'
  location: 'global'
  tags: tags
  properties: { dataLocation: acsDataLocation }
}

resource emailDomain 'Microsoft.Communication/emailServices/domains@2023-04-01' = {
  parent: emailService
  name: 'AzureManagedDomain'
  location: 'global'
  tags: tags
  properties: { domainManagement: 'AzureManaged' }
}

resource acs 'Microsoft.Communication/communicationServices@2023-04-01' = {
  name: 'acs-${token}'
  location: 'global'
  tags: tags
  properties: {
    dataLocation: acsDataLocation
    linkedDomains: [emailDomain.id]
  }
}

resource acsSend 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acs.id, identity.id, emailOwnerRole)
  scope: acs
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', emailOwnerRole)
  }
}

// ---- Container Apps ----
resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'cae-${token}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

resource envStorage 'Microsoft.App/managedEnvironments/storages@2024-03-01' = if (useAzureFiles) {
  parent: env
  name: 'quizzydata'
  properties: {
    azureFile: {
      accountName: storage.name
      accountKey: storage!.listKeys().keys[0].value
      shareName: share.name
      accessMode: 'ReadWrite'
    }
  }
}

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  tags: union(tags, { 'azd-service-name': 'web' })
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  dependsOn: [acrPull, acsSend]
  properties: {
    managedEnvironmentId: env.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
      }
      registries: [{ server: registry.properties.loginServer, identity: identity.id }]
    }
    template: {
      containers: [
        {
          name: 'web'
          image: image
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'PORT', value: '3000' }
            { name: 'DATA_DIR', value: '/data' }
            { name: 'PUBLIC_URL', value: 'https://${appName}.${env.properties.defaultDomain}' }
            { name: 'ACS_ENDPOINT', value: 'https://${acs.properties.hostName}' }
            { name: 'EMAIL_SENDER', value: 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}' }
            { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
          ]
          volumeMounts: useAzureFiles ? [{ volumeName: 'data', mountPath: '/data' }] : []
        }
      ]
      // Live game state is in memory and SQLite is a single-writer file: exactly one replica.
      scale: { minReplicas: 1, maxReplicas: 1 }
      volumes: useAzureFiles ? [{ name: 'data', storageType: 'AzureFile', storageName: 'quizzydata', mountOptions: 'nobrl' }] : []
    }
  }
}

output registryLoginServer string = registry.properties.loginServer
output registryName string = registry.name
output appName string = app.name
output appUrl string = 'https://${app.properties.configuration.ingress.fqdn}'
