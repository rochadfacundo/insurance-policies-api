
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";
import { CodigoAseguradora } from "../src/models/aseguradora";
import { PlanMigracionPAS } from "../src/models/migracionPAS";
import { esPASValido } from "../src/validators/pasValidator";

// ============================================================
// CONFIGURACIÓN DE LA MIGRACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const ORGANIZADOR_ID = "excel-mat-72905";
const MATRICULA_ORGANIZADOR = "72905";

const TOTAL_PRODUCTORES_ESPERADO = 318;
const TOTAL_CODIGOS_ESPERADO = 708;

/**
 * Información comercial necesaria para incorporar un productor
 * perteneciente a la organización Martín Isasa.
 */
interface NuevoProductorIsasa {
    nombre: string;
    matricula: string;
    filaOrigen: number;
    companias: CodigoAseguradora[];
}

// ============================================================
// CONSTRUCCIÓN DE CÓDIGOS COMERCIALES
// ============================================================

/**
 * Construye un código comercial propio cuya titularidad
 * fue confirmada por el área comercial.
 *
 * La titularidad del código no implica necesariamente
 * que se encuentre disponible mediante la API de la compañía.
 */
function crearCodigoPropio(
    aseguradoraId: string,
    codigo: string,
    observacionAdicional?: string
): CodigoAseguradora {

    const observacion =
        "Código propio confirmado comercialmente el 30/11/2026.";

    return {
        aseguradoraId,
        codigos: [codigo],
        estado: "PROPIO",
        valorOriginal: codigo,
        observacion: observacionAdicional
            ? `${observacion} ${observacionAdicional}`
            : observacion
    };
}

/**
 * Representa una vinculación comercial cuyo código
 * todavía no fue otorgado por la aseguradora.
 */
function crearCodigoPendiente(
    aseguradoraId: string
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [],
        estado: "PENDIENTE",
        valorOriginal: "Pendiente",
        observacion:
            "Código pendiente según confirmación comercial del 30/11/2026."
    };
}

// ============================================================
// PRODUCTORES DE LA ORGANIZACIÓN
// ============================================================

/**
 * Productores provenientes de la hoja Martin Isasa
 * del archivo AGENDA GENERAL PAS.xlsx.
 *
 * El área comercial confirmó que todos se encuentran activos,
 * son atendidos por Martín Isasa y poseen códigos propios.
 */
const NUEVOS_PRODUCTORES: NuevoProductorIsasa[] = [
    {
        nombre: "PEREZ ALBERTO MANUEL",
        matricula: "61714",
        filaOrigen: 2,
        companias: [
            crearCodigoPropio("atm", "12041"),
            crearCodigoPropio("mercantil-andina", "14222"),
            crearCodigoPropio("rivadavia", "26837")
        ]
    },
    {
        nombre: "MAURICIO ISASA",
        matricula: "72584",
        filaOrigen: 3,
        companias: [
            crearCodigoPropio("mercantil-andina", "14154"),
            crearCodigoPropio("rio-uruguay", "16441")
        ]
    },
    {
        nombre: "BARBARA AGUERO",
        matricula: "86101",
        filaOrigen: 4,
        companias: [
            crearCodigoPropio("mercantil-andina", "14097")
        ]
    },
    {
        nombre: "LEANDRO MIÑO",
        matricula: "99951",
        filaOrigen: 6,
        companias: [
            crearCodigoPropio("mercantil-andina", "95966"),
            crearCodigoPropio("digna", "40294"),
            crearCodigoPropio("rivadavia", "26358")
        ]
    },
    {
        nombre: "LILIANA COCERES",
        matricula: "68305",
        filaOrigen: 7,
        companias: [
            crearCodigoPropio("mercantil-andina", "14390")
        ]
    },
    {
        nombre: "MONIER MARIA JOSE",
        matricula: "69742",
        filaOrigen: 8,
        companias: [
            crearCodigoPropio("mercantil-andina", "86411")
        ]
    },
    {
        nombre: "PAYA ELOY",
        matricula: "109120",
        filaOrigen: 9,
        companias: [
            crearCodigoPropio(
                "mercantil-andina",
                "18199",
                "No encontrado en la API durante la auditoría previa."
            )
        ]
    },
    {
        nombre: "GRILLO LUCIANO",
        matricula: "92954",
        filaOrigen: 10,
        companias: [
            crearCodigoPropio(
                "mercantil-andina",
                "98913",
                "No encontrado en la API durante la auditoría previa."
            )
        ]
    },
    {
        nombre: "OLMEDO JARA JULIA",
        matricula: "102454",
        filaOrigen: 12,
        companias: [
            crearCodigoPropio(
                "mercantil-andina",
                "97699",
                "No encontrado en la API durante la auditoría previa."
            )
        ]
    },
    {
        nombre: "ROMINA GISELE REYNE",
        matricula: "101667",
        filaOrigen: 13,
        companias: [
            crearCodigoPendiente("rivadavia")
        ]
    }
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza un nombre para detectar posibles duplicados
 * independientemente del orden, las tildes y la puntuación.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .trim()
        .split(/\s+/)
        .sort()
        .join(" ");
}

/**
 * Construye un nuevo PAS gestionado por Martín Isasa.
 *
 * Los datos personales y comerciales no informados
 * se mantienen como desconocidos para evitar incorporar
 * información que no haya sido verificada.
 */
function crearPAS(datos: NuevoProductorIsasa): PAS {

    return {
        id: `excel-mat-${datos.matricula}`,
        nombre: datos.nombre,
        matricula: datos.matricula,
        estado: "ACTIVO",
        clasificacion: null,
        vinculo: "ISASA",
        actividadPrincipal: null,
        tieneRC: null,
        estadoRC: "DESCONOCIDO",
        ejecutivaId: null,
        contacto: {},
        companias: datos.companias,
        otrasCompanias: [],
        particularidades:
            "Importado desde la hoja Martin Isasa.",
        productorSuperiorId: ORGANIZADOR_ID,
        tipoGestion: "GESTIONADO_POR_ORGANIZADOR",
        origen: "EXCEL",
        filaOrigen: datos.filaOrigen
    };
}

/**
 * Calcula la cantidad total de códigos comerciales numéricos
 * registrados en la colección de productores.
 */
function contarCodigos(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.reduce(
                (cantidad, compania) =>
                    cantidad + compania.codigos.length,
                0
            ),
        0
    );
}

/**
 * Calcula la cantidad de vinculaciones comerciales,
 * incluyendo aquellas que todavía no poseen código.
 */
function contarVinculaciones(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.length,
        0
    );
}

// ============================================================
// VALIDACIONES PREVIAS
// ============================================================

/**
 * Verifica la identidad y situación comercial del organizador.
 *
 * Martín Isasa debe permanecer activo, atendido directamente
 * por Andrea Collia y sin otro productor superior.
 */
function validarOrganizador(productores: PAS[]): void {

    const coincidencias = productores.filter(
        productor =>
            productor.matricula === MATRICULA_ORGANIZADOR
    );

    const organizador = coincidencias[0];

    if (coincidencias.length !== 1 || !organizador) {

        throw new Error(
            "No se pudo identificar de manera única a Martín Isasa."
        );
    }

    if (
        organizador.id !== ORGANIZADOR_ID ||
        organizador.nombre !== "ISASA MARTIN" ||
        organizador.estado !== "ACTIVO" ||
        organizador.vinculo !== "DIRECTO" ||
        organizador.ejecutivaId !== "andrea-collia" ||
        organizador.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        organizador.productorSuperiorId !== null
    ) {
        throw new Error(
            "El organizador no coincide con la situación previamente auditada."
        );
    }

    const codigosMercantil = organizador.companias.filter(
        compania =>
            compania.aseguradoraId === "mercantil-andina" &&
            compania.estado === "PROPIO" &&
            compania.codigos.includes("87664")
    );

    if (codigosMercantil.length !== 1) {

        throw new Error(
            "No se pudo verificar el código propio de Mercantil Andina de Martín Isasa."
        );
    }
}

/**
 * Verifica que las nuevas incorporaciones no dupliquen
 * productores por ID, matrícula o nombre completo.
 *
 * También controla posibles duplicados dentro del propio
 * conjunto de productores que se desea incorporar.
 */
function validarAltas(
    productores: PAS[],
    altas: PAS[]
): void {

    const ids = new Set(
        productores.map(productor => productor.id)
    );

    const matriculas = new Set(
        productores.map(productor => productor.matricula)
    );

    const nombres = new Set(
        productores.map(productor =>
            normalizarNombre(productor.nombre)
        )
    );

    for (const alta of altas) {

        const id = alta.id;
        const nombre = normalizarNombre(alta.nombre);

        if (!esPASValido(alta)) {

            throw new Error(
                `El nuevo productor ${id} no cumple con el modelo PAS.`
            );
        }

        if (
            ids.has(alta.id) ||
            !alta.matricula ||
            matriculas.has(alta.matricula) ||
            nombres.has(nombre)
        ) {
            throw new Error(
                `Posible productor duplicado: ${alta.nombre}.`
            );
        }

        if (
            alta.estado !== "ACTIVO" ||
            alta.ejecutivaId !== null ||
            alta.tipoGestion !== "GESTIONADO_POR_ORGANIZADOR" ||
            alta.productorSuperiorId !== ORGANIZADOR_ID
        ) {
            throw new Error(
                `Configuración organizativa incorrecta: ${alta.nombre}.`
            );
        }

        ids.add(alta.id);
        matriculas.add(alta.matricula);
        nombres.add(nombre);
    }
}

/**
 * Comprueba la unicidad de los códigos comerciales
 * considerando la aseguradora y el código registrado.
 *
 * La validación se realiza sobre toda la colección,
 * incluyendo los productores que se desean incorporar.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId.trim()}:${codigo.trim()}`;

                const titularAnterior = titulares.get(clave);

                if (titularAnterior !== undefined) {

                    throw new Error(
                        `Código comercial duplicado ${clave}: ` +
                        `${titularAnterior} / ${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

/**
 * Verifica la integridad de las relaciones organizativas.
 *
 * Impide referencias a productores inexistentes,
 * relaciones circulares y dependencias activas
 * respecto de organizadores inactivos.
 */
function validarRelacionesOrganizativas(
    productores: PAS[]
): void {

    const productoresPorId = new Map(
        productores.map(productor => [
            productor.id,
            productor
        ])
    );

    for (const productor of productores) {

        const id = productor.id;

        if (!esPASValido(productor)) {

            throw new Error(
                `Documento PAS inválido: ${id}.`
            );
        }

        const visitados = new Set<string>([id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {

                throw new Error(
                    `Ciclo organizativo detectado en ${id}.`
                );
            }

            const superior = productoresPorId.get(superiorId);

            if (!superior) {

                throw new Error(
                    `Productor superior inexistente: ${superiorId}.`
                );
            }

            if (
                productor.estado === "ACTIVO" &&
                superior.estado !== "ACTIVO"
            ) {
                throw new Error(
                    `Productor superior inactivo: ${superiorId}.`
                );
            }

            visitados.add(superiorId);

            superiorId = superior.productorSuperiorId;
        }
    }
}

/**
 * Verifica que la migración coincida con las cantidades
 * previamente auditadas y confirmadas comercialmente.
 */
function validarCantidades(
    actuales: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    const vinculacionesNuevas =
        contarVinculaciones(proyectados) -
        contarVinculaciones(actuales);

    const codigosNuevos =
        contarCodigos(proyectados) -
        contarCodigos(actuales);

    const codigosPropios = plan.altas.flatMap(
        productor => productor.companias
    ).filter(
        compania => compania.estado === "PROPIO"
    ).reduce(
        (total, compania) =>
            total + compania.codigos.length,
        0
    );

    const vinculacionesPendientes = plan.altas.flatMap(
        productor => productor.companias
    ).filter(
        compania =>
            compania.estado === "PENDIENTE" &&
            compania.codigos.length === 0
    ).length;

    const gestionadosPorIsasa = proyectados.filter(
        productor =>
            productor.productorSuperiorId === ORGANIZADOR_ID &&
            productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
    ).length;

    if (
        plan.altas.length !== 10 ||
        plan.actualizaciones.length !== 0 ||
        proyectados.length !== 328 ||
        codigosNuevos !== 14 ||
        codigosPropios !== 14 ||
        vinculacionesNuevas !== 15 ||
        vinculacionesPendientes !== 1 ||
        gestionadosPorIsasa !== 10
    ) {
        throw new Error(
            "La migración no coincide con las cantidades esperadas."
        );
    }
}

// ============================================================
// PRESENTACIÓN DEL PLAN
// ============================================================

/**
 * Presenta los productores, códigos comerciales
 * y resultados proyectados antes de realizar escrituras.
 */
function mostrarPlan(
    actuales: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("ORGANIZADOR");
    console.log("========================================");

    console.table({
        nombre: "ISASA MARTIN",
        matricula: MATRICULA_ORGANIZADOR,
        id: ORGANIZADOR_ID,
        ejecutiva: "andrea-collia"
    });

    console.log("\n========================================");
    console.log("PRODUCTORES A INCORPORAR");
    console.log("========================================");

    console.table(plan.altas.map(productor => ({
        nombre: productor.nombre,
        matricula: productor.matricula,
        filaOrigen: productor.filaOrigen,
        tipoGestion: productor.tipoGestion,
        productorSuperiorId: productor.productorSuperiorId
    })));

    console.log("\n========================================");
    console.log("CÓDIGOS COMERCIALES A INCORPORAR");
    console.log("========================================");

    console.table(
        plan.altas.flatMap(productor =>
            productor.companias.map(compania => ({
                productor: productor.nombre,
                aseguradora: compania.aseguradoraId,
                codigo: compania.codigos.join(", ") || "-",
                estado: compania.estado
            }))
        )
    );

    console.log("\n========================================");
    console.log("RESUMEN DE MIGRACIÓN");
    console.log("========================================");

    console.table({
        productoresActuales: actuales.length,
        productoresProyectados: proyectados.length,
        altas: plan.altas.length,
        actualizaciones: plan.actualizaciones.length,
        vinculacionesActuales: contarVinculaciones(actuales),
        vinculacionesProyectadas: contarVinculaciones(proyectados),
        codigosActuales: contarCodigos(actuales),
        codigosProyectados: contarCodigos(proyectados),
        gestionDirecta: proyectados.filter(
            productor =>
                productor.tipoGestion === "EJECUTIVA_ASIGNADA"
        ).length,
        gestionadosPorOrganizador: proyectados.filter(
            productor =>
                productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
        ).length,
        gestionadosPorIsasa: proyectados.filter(
            productor =>
                productor.productorSuperiorId === ORGANIZADOR_ID &&
                productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
        ).length,
        autogestionados: proyectados.filter(
            productor =>
                productor.tipoGestion === "AUTOGESTIONADO"
        ).length,
        sinAsignar: proyectados.filter(
            productor =>
                productor.tipoGestion === "SIN_ASIGNAR"
        ).length
    });
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la migración de la organización Martín Isasa.
 *
 * Por defecto funciona en modo simulación.
 * Las escrituras requieren el argumento explícito --aplicar
 * y se realizan mediante una única operación batch atómica.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN ORGANIZACIÓN ISASA");
    console.log(APLICAR ? "MODO APLICACIÓN" : "MODO SIMULACIÓN");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const registros = await repository.obtenerTodosVersionados();

    const productores = registros.map(
        registro => registro.productor
    );

    if (
        productores.length !== TOTAL_PRODUCTORES_ESPERADO ||
        contarCodigos(productores) !== TOTAL_CODIGOS_ESPERADO
    ) {
        throw new Error(
            "El estado actual de Firestore no coincide con la auditoría previa."
        );
    }

    validarOrganizador(productores);

    validarCodigosComerciales(productores);

    const plan: PlanMigracionPAS = {
        altas: NUEVOS_PRODUCTORES.map(crearPAS),
        actualizaciones: []
    };

    validarAltas(productores, plan.altas);

    const proyectados = [
        ...productores,
        ...plan.altas
    ];

    validarCodigosComerciales(proyectados);

    validarRelacionesOrganizativas(proyectados);

    validarCantidades(productores, proyectados, plan);

    mostrarPlan(productores, proyectados, plan);

    console.log("\nValidaciones completadas correctamente.");

    if (!APLICAR) {

        console.log("\nSimulación finalizada.");
        console.log("No se realizaron escrituras en Firestore.");

        return;
    }

    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA");
    console.log("========================================");

    console.table(resultado);
}

main().catch(error => {

    console.error("\nError durante la migración:", error);

    process.exitCode = 1;
});
