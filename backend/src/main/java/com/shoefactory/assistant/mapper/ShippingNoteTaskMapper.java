package com.shoefactory.assistant.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.shoefactory.assistant.entity.ShippingNoteTask;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import java.util.List;

public interface ShippingNoteTaskMapper extends BaseMapper<ShippingNoteTask> {
    @Select("SELECT * FROM shipping_note_task WHERE id = #{id} FOR UPDATE")
    ShippingNoteTask selectForUpdate(Long id);

    @Select("""
        <script>
        SELECT t.* FROM shipping_note_task t
        WHERE t.source_type&lt;&gt;3 AND EXISTS (
            SELECT 1 FROM shipping_note_task_item i WHERE i.task_id=t.id AND i.source_detail_id IN
            <foreach collection="detailIds" item="id" open="(" separator="," close=")">#{id}</foreach>
        )
        ORDER BY t.shipping_date DESC,t.id DESC
        </script>
        """)
    Page<ShippingNoteTask> selectForOrderDetails(Page<ShippingNoteTask> page, @Param("detailIds") List<Long> detailIds);
}
