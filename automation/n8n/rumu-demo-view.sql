-- Run once as the owner of the Rumu database. Give n8n SELECT only on this view.
CREATE SQL SECURITY DEFINER VIEW rumu_demo_available AS
SELECT p.city, p.name AS project, u.layout, NULLIF(u.base_price,0) AS price
FROM inventory_units u
JOIN inventory_floors f ON f.id=u.inventory_floor_id
JOIN inventory_towers t ON t.id=f.inventory_tower_id
JOIN inventory_projects p ON p.id=t.inventory_project_id
WHERE p.enterprise_id=1 AND p.status='active' AND p.deleted_at IS NULL
AND u.deleted_at IS NULL AND u.availability_status='available';