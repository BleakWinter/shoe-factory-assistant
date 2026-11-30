package com.shoefactory.assistant.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record SizeSummaryRequest(
        @NotBlank String developmentNo,
        @NotEmpty @Size(max = 2000) List<@NotNull Long> detailIds,
        @Size(max = 40) List<@NotBlank @Size(max = 45) String> visibleColumns
) {
    public SizeSummaryRequest(String developmentNo, List<Long> detailIds) {
        this(developmentNo, detailIds, null);
    }
}
