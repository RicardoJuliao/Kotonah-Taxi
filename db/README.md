# Database

Base PostgreSQL preparada para integrar el frontend actual de Katonah Taxi.

## Archivos

- `schema.sql`: estructura completa del ERP inicial
- `seed.sql`: datos demo para cliente, chofer, vehículo, reserva, viaje, factura y notificación

## Módulos cubiertos

- autenticación básica por usuario y rol
- perfil cliente
- perfil chofer
- vehículos y mantenimiento
- reservas futuras e inmediatas
- viajes y trip breakdown
- gastos del chofer
- balances diarios/semanales del chofer
- facturas, pagos y términos de pago
- notificaciones SMS/email/app

## Orden recomendado

1. Crear la base de datos PostgreSQL.
2. Ejecutar `schema.sql`.
3. Ejecutar `seed.sql`.
4. Conectar luego el frontend a una API que consuma estas tablas.

## Primeras tablas para integrar al frontend actual

- `users`
- `customers`
- `drivers`
- `bookings`
- `trips`
- `trip_details`
- `driver_balances`
- `notifications`
