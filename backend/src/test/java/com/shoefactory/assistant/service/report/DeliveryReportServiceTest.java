package com.shoefactory.assistant.service.report;

import com.shoefactory.assistant.service.report.DeliveryReportSendLog.Status;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.eclipse.angus.mail.util.MailConnectException;
import org.eclipse.angus.mail.util.SocketConnectException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailSendException;

import java.net.SocketTimeoutException;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class DeliveryReportServiceTest {
    @Mock DeliveryReportData data;
    @Mock DeliveryReportRenderer renderer;
    @Mock DeliveryReportMail mail;
    @Mock DeliveryReportSendLog sendLog;
    @Mock MimeMessage message;

    private DeliveryReportService service;

    @BeforeEach
    void setup() {
        service = new DeliveryReportService(data, renderer, mail, sendLog, 0);
    }

    private void prepare(boolean test) throws MessagingException {
        if (!test) {
            when(sendLog.claim(any(LocalDate.class))).thenReturn(Status.CLAIMED);
        }
        when(data.load(any(LocalDate.class))).thenAnswer(call ->
                new DeliveryReportData.Snapshot(call.getArgument(0), List.of()));
        when(renderer.render(any())).thenReturn(List.of());
        when(mail.prepare(any(), any(), anyList(), eq(test))).thenReturn(message);
    }

    private MailSendException connectionFailure() {
        var cause = new MailConnectException(new SocketConnectException("Connect timed out",
                new SocketTimeoutException("Connect timed out"), "smtp.qq.com", 465, 5000));
        return new MailSendException("Mail server connection failed", cause, Map.of(message, cause));
    }

    @Test
    void retriesAConnectionTimeoutAndRecordsSuccessOnlyAfterSubmission() throws MessagingException {
        prepare(false);
        doThrow(connectionFailure()).doNothing().when(mail).send(message);

        var result = service.sendToday(false);

        assertThat(result.status()).isEqualTo("SENT");
        var sequence = inOrder(sendLog, mail);
        sequence.verify(sendLog).claim(result.reportDate());
        sequence.verify(mail).prepare(any(), any(), anyList(), eq(false));
        sequence.verify(mail, times(2)).send(message);
        sequence.verify(sendLog).finish(result.reportDate(), Status.SENT);
        verify(sendLog, never()).finish(any(), eq(Status.FAILED));
        verify(sendLog, never()).finish(any(), eq(Status.UNKNOWN));
        verify(data).load(result.reportDate());
    }

    @Test
    void exhaustedConnectionFailuresRemainRetryableAndDoNotBecomeUnknown() throws MessagingException {
        prepare(false);
        doThrow(connectionFailure()).when(mail).send(message);

        assertThatThrownBy(() -> service.sendToday(false))
                .hasMessageContaining("已尝试 3 次，可重试");

        verify(mail, times(3)).send(message);
        verify(sendLog).finish(any(), eq(Status.FAILED));
        verify(sendLog, never()).finish(any(), eq(Status.UNKNOWN));
        verify(sendLog, never()).finish(any(), eq(Status.SENT));
    }

    @Test
    void doesNotRetryATimeoutWhileSubmittingTheMessage() throws MessagingException {
        prepare(false);
        var cause = new MessagingException("Exception reading response",
                new SocketTimeoutException("Read timed out"));
        doThrow(new MailSendException(Map.of(message, cause))).when(mail).send(message);

        assertThatThrownBy(() -> service.sendToday(false)).hasMessageContaining("发送结果未知");

        verify(mail).send(message);
        verify(sendLog).finish(any(), eq(Status.UNKNOWN));
        verify(sendLog, never()).finish(any(), eq(Status.FAILED));
    }

    @Test
    void doesNotRetryAConnectionCloseFailureAfterTheMessageWasSent() throws MessagingException {
        prepare(false);
        doThrow(new MailSendException("Failed to close server connection after message sending",
                connectionFailure().getCause())).when(mail).send(message);

        assertThatThrownBy(() -> service.sendToday(false)).hasMessageContaining("发送结果未知");

        verify(mail).send(message);
        verify(sendLog).finish(any(), eq(Status.UNKNOWN));
    }

    @Test
    void authenticationFailuresNeedConfigurationCorrection() throws MessagingException {
        prepare(false);
        doThrow(new MailAuthenticationException("Authentication failed")).when(mail).send(message);

        assertThatThrownBy(() -> service.sendToday(false)).hasMessageContaining("QQ 邮箱认证失败");

        verify(mail).send(message);
        verify(sendLog).finish(any(), eq(Status.FAILED));
    }

    @ParameterizedTest
    @EnumSource(value = Status.class, names = {"SENT", "SENDING", "UNKNOWN"})
    void existingClaimsPreventDuplicateSubmission(Status status) {
        when(sendLog.claim(any(LocalDate.class))).thenReturn(status);

        var result = service.sendToday(false);

        assertThat(result.status()).isEqualTo(status == Status.SENT ? "ALREADY_SENT" : status.name());
        verifyNoInteractions(data, renderer);
        verify(mail, never()).send(any());
    }

    @Test
    void generationFailureRemainsRetryableWithoutSubmittingMail() {
        when(sendLog.claim(any(LocalDate.class))).thenReturn(Status.CLAIMED);
        when(data.load(any())).thenThrow(new IllegalStateException("Database unavailable"));

        assertThatThrownBy(() -> service.sendToday(false)).hasMessageContaining("日报生成失败，可重试");

        verify(mail, never()).send(any());
        verify(sendLog).finish(any(), eq(Status.FAILED));
    }

    @Test
    void testMailRetriesWithoutTouchingTheOfficialSendLog() throws MessagingException {
        prepare(true);
        doThrow(connectionFailure()).doNothing().when(mail).send(message);

        assertThat(service.sendToday(true).test()).isTrue();

        verify(mail, times(2)).send(message);
        verifyNoInteractions(sendLog);
    }

    @Test
    void interruptionStopsRetriesAndPreservesTheInterruptFlag() throws MessagingException {
        prepare(false);
        doThrow(connectionFailure()).when(mail).send(message);
        Thread.currentThread().interrupt();
        try {
            assertThatThrownBy(() -> service.sendToday(false)).hasMessageContaining("重试已中断");
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted();
        }

        verify(mail).send(message);
        verify(sendLog).finish(any(), eq(Status.FAILED));
    }
}
