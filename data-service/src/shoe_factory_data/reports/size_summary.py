from datetime import datetime
from io import BytesIO
from math import ceil
from typing import Annotated, Self

from fastapi import APIRouter, HTTPException, Request
from PIL import Image, ImageDraw
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from .delivery_table import DeliveryFonts, wrap_cell
from .routes import PngResponse, render_lock

Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
Count = Annotated[int, Field(strict=True, ge=0)]
BLUE = "#1f4e78"
ORANGE = "#c65911"
INK = "#172f45"
GRID = "#b7c3cc"
TOTAL_FILL = "#ddebf7"
MARGIN = 0
HEADER_HEIGHT = 76
LINE_HEIGHT = 28
MAX_HEIGHT = 8192


class SizeColumn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: Identifier
    label: Identifier
    double_label: Identifier | None = Field(default=None, alias="doubleLabel")


class SizeRow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    order_no: Identifier = Field(alias="orderNo")
    customer_name: str | None = Field(default=None, alias="customerName", max_length=256)
    size_type: str = Field(alias="sizeType", pattern="^(单码|双码)$")
    upper_material: str | None = Field(default=None, alias="upperMaterial")
    lining_material: str | None = Field(default=None, alias="liningMaterial")
    size_quantities: dict[Identifier, Count] = Field(alias="sizeQuantities")
    quantity: Count


class SizeSummaryRenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    development_no: Identifier = Field(alias="developmentNo")
    generated_at: datetime = Field(alias="generatedAt")
    customer_style_nos: list[Identifier] = Field(alias="customerStyleNos", max_length=100)
    colors: list[Identifier] = Field(max_length=100)
    detail_count: int = Field(alias="detailCount", strict=True, gt=0, le=2000)
    order_count: int = Field(alias="orderCount", strict=True, gt=0, le=2000)
    columns: list[SizeColumn] = Field(min_length=1, max_length=24)
    rows: list[SizeRow] = Field(min_length=1, max_length=200)
    totals: dict[Identifier, Count]
    total_quantity: Count = Field(alias="totalQuantity")

    @model_validator(mode="after")
    def reconcile_quantities(self) -> Self:
        keys = [column.key for column in self.columns]
        if len(keys) != len(set(keys)):
            raise ValueError("尺码列不能重复")
        sums = dict.fromkeys(keys, 0)
        for row in self.rows:
            if set(row.size_quantities) - set(keys) or sum(row.size_quantities.values()) != row.quantity:
                raise ValueError("订单尺码与双数不一致")
            for key, count in row.size_quantities.items():
                sums[key] += count
        if set(self.totals) - set(keys) or any(sums[key] != self.totals.get(key, 0) for key in keys):
            raise ValueError("各尺码合计不一致")
        if sum(sums.values()) != self.total_quantity or self.total_quantity <= 0:
            raise ValueError("总双数不一致")
        return self


class SizeSummaryTooLarge(ValueError):
    pass


def render_size_summary(report: SizeSummaryRenderRequest, fonts: DeliveryFonts) -> bytes:
    size_widths = [max(88, ceil(fonts.body.getlength(column.label) + 24),
                       ceil(fonts.body.getlength(column.double_label or "") + 24)) for column in report.columns]
    widths = [230, 260, 300, 280, 110, *size_widths, 110]
    size_start = 5
    edges = [MARGIN]
    for width in widths:
        edges.append(edges[-1] + width)
    width = edges[-1] + MARGIN + 1
    table_top = MARGIN
    order_lines = [wrap_cell(row.order_no, fonts.body, widths[0] - 24) for row in report.rows]
    def material_lines(value: str | None, column: int) -> list[str]:
        return [line for paragraph in ((value or "").strip().splitlines() or ["—"])
                for line in wrap_cell(paragraph, fonts.body, widths[column] - 24)]
    upper_lines = [material_lines(row.upper_material, 2) for row in report.rows]
    lining_lines = [material_lines(row.lining_material, 3) for row in report.rows]
    heights = [max(62, max(len(order), len(upper), len(lining)) * LINE_HEIGHT + 14)
               for order, upper, lining in zip(order_lines, upper_lines, lining_lines)]
    style_lines = wrap_cell(report.development_no, fonts.body, widths[1] - 24)
    heights[-1] += max(0, len(style_lines) * LINE_HEIGHT + 16 - sum(heights))
    table_bottom = table_top + HEADER_HEIGHT + sum(heights)
    total_bottom = table_bottom + 56
    height = total_bottom + MARGIN + 1
    if height > MAX_HEIGHT or width > 4096:
        raise SizeSummaryTooLarge("图片超出尺寸限制，请减少选中的订单后重试")

    with Image.new("RGB", (width, height), "white") as image:
        draw = ImageDraw.Draw(image)
        header_bottom = table_top + HEADER_HEIGHT
        draw.rectangle((edges[0], table_top, edges[-1], header_bottom), fill=BLUE)
        for column, label in [(0, "订单号"), (1, "款号"), (2, "面料"), (3, "里料/垫脚"),
                              (4, "单/双码"), (len(widths) - 1, "合计")]:
            draw.text(((edges[column] + edges[column + 1]) // 2, table_top + HEADER_HEIGHT // 2), label,
                      font=fonts.body, fill="white", anchor="mm")
        for index, column in enumerate(report.columns, size_start):
            left, right = edges[index:index + 2]
            if column.double_label:
                draw.rectangle((left, table_top, right, table_top + HEADER_HEIGHT // 2), fill=ORANGE)
                draw.text(((left + right) // 2, table_top + 19), column.double_label, font=fonts.body, fill="white", anchor="mm")
            draw.text(((left + right) // 2, table_top + 57), column.label, font=fonts.body, fill="white", anchor="mm")
        for edge in edges:
            draw.line((edge, table_top, edge, header_bottom), fill="white", width=1)
        draw.line((edges[size_start], table_top + HEADER_HEIGHT // 2, edges[-2], table_top + HEADER_HEIGHT // 2), fill="white", width=1)

        y = header_bottom
        for index, (row, row_height) in enumerate(zip(report.rows, heights)):
            middle = y + row_height // 2
            for column_index, lines in [(0, order_lines[index]), (2, upper_lines[index]), (3, lining_lines[index])]:
                for number, line in enumerate(lines):
                    draw.text((edges[column_index] + 12, middle + (number - (len(lines) - 1) / 2) * LINE_HEIGHT), line,
                              font=fonts.body, fill=INK, anchor="lm")
            draw.text(((edges[4] + edges[5]) // 2, middle), row.size_type, font=fonts.body, fill=INK, anchor="mm")
            for column_index, column in enumerate(report.columns, size_start):
                quantity = row.size_quantities.get(column.key, 0)
                if quantity > 0:
                    draw.text((edges[column_index + 1] - 12, middle), f"{quantity:,}",
                              font=fonts.body, fill=INK, anchor="rm")
            draw.text((edges[-1] - 12, middle), f"{row.quantity:,}", font=fonts.body, fill=INK, anchor="rm")
            y += row_height
            draw.line((edges[0], y, edges[1], y), fill=GRID, width=1)
            draw.line((edges[2], y, edges[-1], y), fill=GRID, width=1)
        for index, line in enumerate(style_lines):
            draw.text(((edges[1] + edges[2]) // 2, (header_bottom + table_bottom) // 2 + (index - (len(style_lines) - 1) / 2) * LINE_HEIGHT),
                      line, font=fonts.body, fill=INK, anchor="mm")
        draw.rectangle((edges[0], table_bottom, edges[-1], total_bottom), fill=TOTAL_FILL)
        draw.text((edges[0] + 12, table_bottom + 28), "合计", font=fonts.body, fill=INK, anchor="lm")
        for index, column in enumerate(report.columns, size_start):
            quantity = report.totals.get(column.key, 0)
            if quantity > 0:
                draw.text((edges[index + 1] - 12, table_bottom + 28), f"{quantity:,}", font=fonts.body, fill=INK, anchor="rm")
        draw.text((edges[-1] - 12, table_bottom + 28), f"{report.total_quantity:,}", font=fonts.body, fill=INK, anchor="rm")
        for edge in edges:
            draw.line((edge, header_bottom, edge, total_bottom), fill=GRID, width=1)
        for border in (header_bottom, table_bottom, total_bottom):
            draw.line((edges[0], border, edges[-1], border), fill=GRID, width=1)
        output = BytesIO()
        image.save(output, format="PNG", optimize=True)
        return output.getvalue()


router = APIRouter(prefix="/reports/size-summary")


@router.post("/render", response_class=PngResponse)
def render_size_summary_report(report: SizeSummaryRenderRequest, request: Request) -> PngResponse:
    try:
        with render_lock:
            image = render_size_summary(report, request.app.state.delivery_fonts)
    except SizeSummaryTooLarge as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return PngResponse(content=image)
