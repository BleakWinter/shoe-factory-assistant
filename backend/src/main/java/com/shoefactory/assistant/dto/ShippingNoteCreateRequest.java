package com.shoefactory.assistant.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;

import java.time.LocalDate;
import java.util.List;

public class ShippingNoteCreateRequest {

    private String recipientName;
    private LocalDate shippingDate;
    private Long receivingRecordId;
    private List<Long> receivingOrderIds;
    private List<Long> receivingDetailIds;
    private List<Long> receivingRecordIds;
    private String requestId;
    @Valid
    @NotEmpty
    private List<ShippingNoteItemRequest> items;

    public String getRecipientName() { return recipientName; }
    public void setRecipientName(String recipientName) { this.recipientName = recipientName; }
    public LocalDate getShippingDate() { return shippingDate; }
    public void setShippingDate(LocalDate shippingDate) { this.shippingDate = shippingDate; }
    public List<ShippingNoteItemRequest> getItems() { return items; }
    public void setItems(List<ShippingNoteItemRequest> items) { this.items = items; }
    public Long getReceivingRecordId() { return receivingRecordId; }
    public void setReceivingRecordId(Long value) { receivingRecordId = value; }
    public List<Long> getReceivingOrderIds() { return receivingOrderIds; }
    public void setReceivingOrderIds(List<Long> value) { receivingOrderIds = value; }
    public List<Long> getReceivingDetailIds() { return receivingDetailIds; }
    public void setReceivingDetailIds(List<Long> value) { receivingDetailIds = value; }
    public List<Long> getReceivingRecordIds() { return receivingRecordIds; }
    public void setReceivingRecordIds(List<Long> value) { receivingRecordIds = value; }
    public String getRequestId() { return requestId; }
    public void setRequestId(String value) { requestId = value; }
}
