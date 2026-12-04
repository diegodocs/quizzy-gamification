targetScope = 'subscription'

@minLength(1)
@maxLength(32)
@description('Name of the azd environment; used to derive resource names.')
param environmentName string

@minLength(1)
@description('Primary Azure region.')
param location string

@allowed(['United States', 'Europe', 'UK', 'Australia', 'Asia Pacific', 'Japan', 'France', 'Germany', 'Switzerland', 'Norway', 'Korea', 'India', 'Brazil', 'Canada', 'Africa', 'UAE', 'Sweden', 'Italy', 'Poland', 'Spain', 'Qatar', 'Mexico', 'Singapore', 'Israel', 'Taiwan'])
@description('Data residency of Azure Communication Services.')
param acsDataLocation string = 'United States'

var tags = { 'azd-env-name': environmentName }

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

module resources 'resources.bicep' = {
  name: 'resources'
  scope: rg
  params: {
    environmentName: environmentName
    location: location
    acsDataLocation: acsDataLocation
    tags: tags
  }
}

output AZURE_LOCATION string = location
output AZURE_RESOURCE_GROUP string = rg.name
output AZURE_CONTAINER_REGISTRY_ENDPOINT string = resources.outputs.registryLoginServer
output AZURE_CONTAINER_REGISTRY_NAME string = resources.outputs.registryName
output SERVICE_WEB_NAME string = resources.outputs.appName
output SERVICE_WEB_URI string = resources.outputs.appUrl
