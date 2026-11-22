package com.shoefactory.assistant.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record SizeSummaryRequest(
        @NotBlank String developmentNo,
        @NotEmpty @Size(max = 2000) List<@NotNull Long> detailIds
) {}
