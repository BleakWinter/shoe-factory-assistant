package com.shoefactory.assistant.service.report;

import com.shoefactory.assistant.common.BusinessException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

import java.net.URI;
import java.util.Arrays;
import java.util.HexFormat;

@Component
public class SizeSummaryRenderer {
    private static final MediaType PNG = MediaType.valueOf("image/png");
    private static final byte[] SIGNATURE = HexFormat.of().parseHex("89504e470d0a1a0a");
    private final RestClient client;
    private final URI url;

    public SizeSummaryRenderer(RestClient.Builder builder,
            @Value("${app.size-summary.render-url:http://data-service:8000/reports/size-summary/render}") URI url) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(5000);
        factory.setReadTimeout(15000);
        this.client = builder.requestFactory(factory).build();
        this.url = url;
    }

    public byte[] render(SizeSummaryReport report) {
        try {
            var result = client.post().uri(url).contentType(MediaType.APPLICATION_JSON).accept(PNG)
                    .body(report).retrieve().toEntity(byte[].class);
            byte[] bytes = result.getBody();
            var type = result.getHeaders().getContentType();
            if (type == null || !PNG.equalsTypeAndSubtype(type) || bytes == null || bytes.length <= SIGNATURE.length
                    || !Arrays.equals(bytes, 0, SIGNATURE.length, SIGNATURE, 0, SIGNATURE.length)) {
                throw new BusinessException("绘图服务未返回有效图片，请稍后重试");
            }
            return bytes;
        } catch (RestClientResponseException error) {
            throw new BusinessException(error.getStatusCode().value() == 422
                    ? "选中的订单或尺码过多，请减少选择后重新生成" : "尺码汇总绘图服务暂时不可用");
        } catch (RestClientException error) {
            throw new BusinessException("无法连接尺码汇总绘图服务，请确认 data-service 已启动");
        }
    }
}
