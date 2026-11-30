from datetime import datetime
from dataclasses import dataclass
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
    outsole: str | None = None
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
    visible_columns: list[Identifier] | None = Field(default=None, alias="visibleColumns", max_length=40)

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
        if self.visible_columns is not None:
            allowed = {"orderNo", "developmentNo", "upperMaterial", "liningMaterial", "outsole", "sizeType", "quantity", "shipmentStatus"}
            allowed.update(f"size:{key}" for key in keys)
            if (len(set(self.visible_columns)) != len(self.visible_columns)
                    or set(self.visible_columns) - allowed
                    or not {"orderNo", "sizeType", "quantity"}.issubset(self.visible_columns)):
                raise ValueError("显示列无效，请保留订单号、单/双码和订单双数")
        return self


class SizeSummaryTooLarge(ValueError):
    pass


@dataclass(frozen=True)
class RenderColumn:
    key: str
    label: str
    width: int
    double_label: str | None = None


def render_size_summary(report: SizeSummaryRenderRequest, fonts: DeliveryFonts) -> bytes:
    definitions = {"orderNo": ("订单号", 230), "developmentNo": ("款号", 260),
                   "upperMaterial": ("面料", 300), "liningMaterial": ("里料/垫脚", 280),
                   "outsole": ("大底", 280), "sizeType": ("单/双码", 110),
                   "quantity": ("合计", 110), "shipmentStatus": ("出货状态", 130)}
    sizes = {f"size:{column.key}": column for column in report.columns}
    visible = report.visible_columns
    if visible is None:
        visible = ["orderNo", "developmentNo", "sizeType", *sizes, "quantity"]
    columns = []
    for key in visible:
        if key in sizes:
            size = sizes[key]
            columns.append(RenderColumn(key, size.label,
                max(88, ceil(fonts.body.getlength(size.label) + 24),
                    ceil(fonts.body.getlength(size.double_label or "") + 24)), size.double_label))
        else:
            label, width = definitions[key]
            columns.append(RenderColumn(key, label, width))
    edges = [MARGIN]
    for column in columns:
        edges.append(edges[-1] + column.width)
    width = edges[-1] + MARGIN + 1
    table_top = MARGIN
    def cell_lines(value: str | None, column: RenderColumn) -> list[str]:
        return [line for paragraph in ((value or "").strip().splitlines() or ["—"])
                for line in wrap_cell(paragraph, fonts.body, column.width - 24)]
    row_lines = []
    for row in report.rows:
        fields = {"orderNo": row.order_no, "developmentNo": "", "sizeType": row.size_type,
                  "upperMaterial": row.upper_material, "liningMaterial": row.lining_material,
                  "outsole": row.outsole, "shipmentStatus": "未出货", "quantity": f"{row.quantity:,}"}
        cells = []
        for column in columns:
            if column.key.startswith("size:"):
                count = row.size_quantities.get(column.key[5:], 0)
                cells.append([f"{count:,}" if count else ""])
            else:
                cells.append(cell_lines(fields[column.key], column))
        row_lines.append(cells)
    heights = [max(62, max(map(len, cells)) * LINE_HEIGHT + 14) for cells in row_lines]
    style_index = next((index for index, column in enumerate(columns) if column.key == "developmentNo"), None)
    style_lines = cell_lines(report.development_no, columns[style_index]) if style_index is not None else []
    if style_lines:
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
        for index, column in enumerate(columns):
            left, right = edges[index:index + 2]
            if column.key.startswith("size:"):
                if column.double_label:
                    draw.rectangle((left, table_top, right, table_top + HEADER_HEIGHT // 2), fill=ORANGE)
                    draw.text(((left + right) // 2, table_top + 19), column.double_label, font=fonts.body, fill="white", anchor="mm")
                draw.text(((left + right) // 2, table_top + 57), column.label, font=fonts.body, fill="white", anchor="mm")
                draw.line((left, table_top + HEADER_HEIGHT // 2, right, table_top + HEADER_HEIGHT // 2), fill="white", width=1)
            else:
                draw.text(((left + right) // 2, table_top + HEADER_HEIGHT // 2), column.label,
                          font=fonts.body, fill="white", anchor="mm")
        for edge in edges:
            draw.line((edge, table_top, edge, header_bottom), fill="white", width=1)

        y = header_bottom
        for index, (row, row_height) in enumerate(zip(report.rows, heights)):
            middle = y + row_height // 2
            for column_index, (column, lines) in enumerate(zip(columns, row_lines[index])):
                if column.key == "developmentNo":
                    continue
                align = "r" if column.key.startswith("size:") or column.key == "quantity" else "m" if column.key in {"sizeType", "shipmentStatus"} else "l"
                x = edges[column_index + 1] - 12 if align == "r" else (edges[column_index] + edges[column_index + 1]) // 2 if align == "m" else edges[column_index] + 12
                for number, line in enumerate(lines):
                    draw.text((x, middle + (number - (len(lines) - 1) / 2) * LINE_HEIGHT), line,
                              font=fonts.body, fill=INK, anchor=f"{align}m")
            y += row_height
            for column_index, column in enumerate(columns):
                if column.key != "developmentNo":
                    draw.line((edges[column_index], y, edges[column_index + 1], y), fill=GRID, width=1)
        if style_index is not None:
            for index, line in enumerate(style_lines):
                draw.text(((edges[style_index] + edges[style_index + 1]) // 2,
                           (header_bottom + table_bottom) // 2 + (index - (len(style_lines) - 1) / 2) * LINE_HEIGHT),
                          line, font=fonts.body, fill=INK, anchor="mm")
        draw.rectangle((edges[0], table_bottom, edges[-1], total_bottom), fill=TOTAL_FILL)
        for index, column in enumerate(columns):
            if column.key == "orderNo":
                draw.text((edges[index] + 12, table_bottom + 28), "合计", font=fonts.body, fill=INK, anchor="lm")
            quantity = report.total_quantity if column.key == "quantity" else report.totals.get(column.key[5:], 0) if column.key.startswith("size:") else 0
            if quantity > 0:
                draw.text((edges[index + 1] - 12, table_bottom + 28), f"{quantity:,}", font=fonts.body, fill=INK, anchor="rm")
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
