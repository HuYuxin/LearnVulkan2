#ifndef LIGHTS_HPP
#define LIGHTS_HPP
#include <glm/glm.hpp>

struct DirectionalLight {
    glm::vec3 direction;
    float intensity;
    glm::vec3 ambient;
    float padding2;
    glm::vec3 diffuse;
    float padding3;
    glm::vec3 specular;
    float padding4;
};

struct PointLightData {
    glm::vec3 position;
    float constant;
    glm::vec3 diffuse;
    float quadratic;
    glm::vec3 specular;
    float linear;
    float intensity;
    float radius;
    float padding1;
    float padding2;
};

struct PointLight {
    glm::vec3 position;
    float radius;
};

#endif