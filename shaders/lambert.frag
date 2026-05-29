#version 450

layout(location = 0) in vec3 fragPositionWorldSpace;
layout(location = 1) in vec2 fragTexCoord;
layout(location = 2) in mat3 fragTBN;
layout(location = 5) in vec4 fragPositionLightSpace;

layout(location = 0) out vec4 outColor;

layout(set = 0, binding = 0) uniform UniformBufferObject {
    mat4 model;
    mat4 view;
    mat4 proj;
    mat4 lightSpaceMatrix;
    vec3 viewDir;
    int pointLightCount;
} ubo;
layout(set = 1, binding = 0) uniform sampler2D shadowMap;
layout(set = 2, binding = 0) uniform sampler2D baseColorTexSampler;
layout(set = 2, binding = 1) uniform sampler2D metallicRoughnessTexSampler;
layout(set = 2, binding = 2) uniform sampler2D normalTexSampler;
layout(set = 3, binding = 0) uniform DirLightUBO {
    vec3 direction;
    float intensity;
    vec3 ambient;
    float padding2;
    vec3 diffuse;
    float padding3;
    vec3 specular;
    float padding4;
} dirLight;

#define MAX_POINT_LIGHTS 1024

struct PointLightData {
    vec3 position;
    float constant;
    vec3 diffuse;
    float quadratic;
    vec3 specular;
    float linear;
    float intensity;
    float radius;
    float padding1;
    float padding2;
};

layout(set = 4, binding = 0) uniform PointLightUBO {
    PointLightData lights[MAX_POINT_LIGHTS];
} pointLights;

float calculateShadowFactor(vec4 fragmentPositionLightSpace) {
    vec3 lightSpaceProjectionCoords = fragmentPositionLightSpace.xyz / fragmentPositionLightSpace.w;
    lightSpaceProjectionCoords.xy = lightSpaceProjectionCoords.xy * 0.5 + 0.5;
    float closestDepthToLight = texture(shadowMap, lightSpaceProjectionCoords.xy).r;
    float currentDepth = lightSpaceProjectionCoords.z;
    return currentDepth > (closestDepthToLight + 0.1) ? 1.0 : 0.0;
}

vec3 getDirectionalLight(vec3 viewDir)
{
    vec3 normal = texture(normalTexSampler, fragTexCoord).rgb * 2.0 - 1.0;
    vec3 worldSpaceNormal = normalize(fragTBN * normal);
    vec3 lightDir = normalize(-dirLight.direction);
    float lambertFactor = max(dot(worldSpaceNormal, lightDir), 0.0);
    vec3 reflectionDir = reflect(-lightDir, worldSpaceNormal);

    vec3 baseColor = texture(baseColorTexSampler, fragTexCoord).rgb;
    float metallic = texture(metallicRoughnessTexSampler, fragTexCoord).b;
    float roughness = texture(metallicRoughnessTexSampler, fragTexCoord).g;

    float shiness = mix(256.0, 2.0, roughness);
    vec3 fresnel = mix(vec3(0.04), baseColor, metallic);
    float specularFactor = pow(max(dot(viewDir, reflectionDir), 0.0), shiness);

    vec3 diffuseColor = baseColor * (1.0 - metallic);
    vec3 ambient = dirLight.ambient * baseColor;
    vec3 diffuse = dirLight.diffuse * lambertFactor * diffuseColor;
    vec3 specular = dirLight.specular * specularFactor * fresnel;

    return (ambient + diffuse + specular) * dirLight.intensity;
}

vec3 CalcPointLight(int lightIndex, vec3 viewDir)
{
    // return vec3(0.0) if the distance to point light is greater than point light's radius
    float distance = length(pointLights.lights[lightIndex].position - fragPositionWorldSpace);
    if (distance > pointLights.lights[lightIndex].radius) return vec3(0.0);

    // return vec3(0.0) if the lambertFactor is less than or equal to 0
    vec3 normal = texture(normalTexSampler, fragTexCoord).rgb * 2.0 - 1.0;
    vec3 worldSpaceNormal = normalize(fragTBN * normal);
    vec3 lightDir = normalize(pointLights.lights[lightIndex].position - fragPositionWorldSpace);
    float lambertFactor = dot(worldSpaceNormal, lightDir);
    if (lambertFactor <= 0.0) return vec3(0.0);

    vec3 reflectDir = reflect(-lightDir, worldSpaceNormal);
    vec3 baseColor = texture(baseColorTexSampler, fragTexCoord).rgb;
    float metallic = texture(metallicRoughnessTexSampler, fragTexCoord).b;
    float roughness = texture(metallicRoughnessTexSampler, fragTexCoord).g;

    float shiness = mix(256.0, 2.0, roughness);
    vec3 fresnel = mix(vec3(0.04), baseColor, metallic);
    float specularFactor = pow(max(dot(viewDir, reflectDir), 0.0), shiness);

    // attenuation
    float attenuation = 1.0 / (pointLights.lights[lightIndex].constant + pointLights.lights[lightIndex].linear * distance +
		     pointLights.lights[lightIndex].quadratic * (distance * distance));

    vec3 diffuse  = pointLights.lights[lightIndex].diffuse  * baseColor * lambertFactor;
    vec3 specular = pointLights.lights[lightIndex].specular * specularFactor * fresnel;
    diffuse  *= attenuation;
    specular *= attenuation;
    return (diffuse + specular) * pointLights.lights[lightIndex].intensity;
}

void main() {
    vec3 lightingResult = getDirectionalLight(normalize(ubo.viewDir));
    for (int pointLightIndex = 0; pointLightIndex < ubo.pointLightCount; pointLightIndex++) {
        lightingResult += CalcPointLight(pointLightIndex, normalize(ubo.viewDir));
    }
    lightingResult = min(lightingResult, vec3(1.0));
    outColor = vec4(lightingResult, 1.0);
}
