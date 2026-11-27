package com.shoefactory.assistant;

import org.springframework.boot.SpringApplication;

/** Local UI integration against the real backend and an isolated test database. */
public class ReceivingIntegrationServer {

    public static void main(String[] args) {
        SpringApplication app = new SpringApplication(ShoeFactoryAssistantApplication.class);
        app.setAdditionalProfiles("receiving-test");
        app.run(args);
    }
}
