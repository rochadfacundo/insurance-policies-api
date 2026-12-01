
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";
import { CodigoAseguradora } from "../src/models/aseguradora";
import {
    PASVersionado,
    PlanMigracionPAS
} from "../src/models/migracionPAS";
import { esPASValido } from "../src/validators/pasValidator";

// ============================================================
// CONFIGURACIÓN DE LA MIGRACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const ALCALDE_ID = "excel-mat-1292";
const BLANCO_ID = "excel-mat-81783";
const PETRAY_ID = "excel-mat-82529";

const EJECUTIVA_ALCALDE = "america-franze";

const TOTAL_PAS_ESPERADO = 330;
const TOTAL_CODIGOS_ESPERADO = 726;
const TOTAL_VINCULACIONES_ESPERADO = 1145;

const TOTAL_GESTIONADOS_ESPERADO = 19;
const TOTAL_DIRECTOS_ESPERADO = 309;

// ============================================================
// DEFINICIÓN DE SUBCÓDIGOS
// ============================================================

/**
 * Representa una cuenta comercial de RUS perteneciente
 * a la organización Manfredi y Alcalde.
 *
 * El referente identifica a la persona informada en la
 * planilla original, sin implicar que posea matrícula PAS.
 */
interface SubcodigoAlcalde {

    codigo: string;
    cuenta: number;
    referente: string | null;
    filaOrigen: number | null;
    usoActualConfirmado: boolean;
}

/**
 * Subcódigos identificados mediante el cruce entre
 * la planilla comercial y el catálogo de RUS.
 *
 * Su conservación fue confirmada comercialmente
 * el 01/12/2026.
 */
const SUBCODIGOS: SubcodigoAlcalde[] = [
    {
        codigo: "14943",
        cuenta: 2,
        referente: "AZZARI RODRIGUEZ PABLO MARTIN",
        filaOrigen: 4,
        usoActualConfirmado: false
    },
    {
        codigo: "14944",
        cuenta: 3,
        referente: "ROMINA GAITAN",
        filaOrigen: 5,
        usoActualConfirmado: false
    },
    {
        codigo: "14948",
        cuenta: 4,
        referente: "MODICA DIEGO HERNAN",
        filaOrigen: 3,
        usoActualConfirmado: false
    },
    {
        codigo: "14966",
        cuenta: 5,
        referente: "CUEVAS NATALIA",
        filaOrigen: 6,
        usoActualConfirmado: false
    },
    {
        codigo: "14977",
        cuenta: 6,
        referente: "DE LISIO JOSE ANTONIO",
        filaOrigen: 2,
        usoActualConfirmado: false
    },
    {
        codigo: "15078",
        cuenta: 7,
        referente: "SALVO JUAN IGNACIO",
        filaOrigen: 7,
        usoActualConfirmado: false
    },
    {
        codigo: "15547",
        cuenta: 8,
        referente: null,
        filaOrigen: null,
        usoActualConfirmado: true
    },
    {
        codigo: "16604",
        cuenta: 9,
        referente: "BUSALMEN GUADALUPE",
        filaOrigen: 8,
        usoActualConfirmado: false
    }
];

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

/**
 * Normaliza nombres independientemente del orden
 * de sus componentes, tildes y signos de puntuación.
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
 * Obtiene la cantidad total de códigos comerciales
 * registrados en la colección de productores.
 */
function contarCodigos(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.reduce(
                (subtotal, compania) =>
                    subtotal + compania.codigos.length,
                0
            ),
        0
    );
}

/**
 * Obtiene la cantidad de vinculaciones con aseguradoras,
 * incluyendo registros sin códigos comerciales informados.
 */
function contarVinculaciones(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.length,
        0
    );
}

/**
 * Cuenta productores según su modalidad de gestión comercial.
 */
function contarPorTipoGestion(
    productores: PAS[],
    tipo: PAS["tipoGestion"]
): number {

    return productores.filter(
        productor => productor.tipoGestion === tipo
    ).length;
}

/**
 * Comprueba que cada código comercial se encuentre
 * registrado una sola vez dentro de su aseguradora.
 *
 * Detecta duplicidades internas y entre diferentes PAS.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId}:${codigo.trim()}`;

                const titularAnterior = titulares.get(clave);

                if (titularAnterior !== undefined) {

                    throw new Error(
                        `Código duplicado: ${clave}. ` +
                        `Productores: ${titularAnterior} y ` +
                        `${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

// ============================================================
// VALIDACIONES DEL ESTADO INICIAL
// ============================================================

/**
 * Verifica que la colección conserve el estado registrado
 * después de la regularización de Maffoni.
 *
 * Cualquier modificación posterior requiere revisar
 * nuevamente las cantidades esperadas.
 */
function validarEstadoInicial(productores: PAS[]): void {

    if (productores.length !== TOTAL_PAS_ESPERADO) {

        throw new Error(
            `Cantidad inesperada de PAS: ${productores.length}.`
        );
    }

    if (contarCodigos(productores) !== TOTAL_CODIGOS_ESPERADO) {

        throw new Error(
            "La cantidad inicial de códigos comerciales cambió."
        );
    }

    if (
        contarVinculaciones(productores) !==
        TOTAL_VINCULACIONES_ESPERADO
    ) {

        throw new Error(
            "La cantidad inicial de vinculaciones cambió."
        );
    }

    if (
        contarPorTipoGestion(
            productores,
            "GESTIONADO_POR_ORGANIZADOR"
        ) !== TOTAL_GESTIONADOS_ESPERADO
    ) {

        throw new Error(
            "La cantidad inicial de PAS gestionados cambió."
        );
    }

    if (
        contarPorTipoGestion(
            productores,
            "EJECUTIVA_ASIGNADA"
        ) !== TOTAL_DIRECTOS_ESPERADO
    ) {

        throw new Error(
            "La cantidad inicial de asignaciones directas cambió."
        );
    }

    validarCodigosComerciales(productores);
}

/**
 * Recupera el documento versionado de Alcalde y verifica
 * su identidad, estado y configuración comercial.
 */
function obtenerAlcalde(
    registros: PASVersionado[]
): PASVersionado {

    const coincidencias = registros.filter(
        registro => registro.productor.matricula === "1292"
    );

    const registro = coincidencias[0];

    if (coincidencias.length !== 1 || !registro) {

        throw new Error(
            "No se encontró una matrícula única para Alcalde."
        );
    }

    const productor = registro.productor;

    if (
        productor.id !== ALCALDE_ID ||
        normalizarNombre(productor.nombre) !==
            normalizarNombre("MANFREDI Y ALCALDE") ||
        productor.estado !== "ACTIVO" ||
        productor.clasificacion !== "FULL" ||
        productor.vinculo !== "DIRECTO" ||
        productor.ejecutivaId !== EJECUTIVA_ALCALDE ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.productorSuperiorId !== null
    ) {

        throw new Error(
            "La identidad o gestión comercial de Alcalde cambió."
        );
    }

    return registro;
}

/**
 * Verifica que las cuatro vinculaciones originales de Alcalde
 * coincidan con el estado observado durante la auditoría.
 */
function validarCompaniasAlcalde(productor: PAS): void {

    const esperadas = [
        {
            aseguradoraId: "mercantil-andina",
            codigo: "86585"
        },
        {
            aseguradoraId: "rio-uruguay",
            codigo: "6733"
        },
        {
            aseguradoraId: "federacion-patronal",
            codigo: "26107"
        },
        {
            aseguradoraId: "rivadavia",
            codigo: "16715"
        }
    ];

    if (productor.companias.length !== esperadas.length) {

        throw new Error(
            "La cantidad inicial de compañías de Alcalde cambió."
        );
    }

    for (const esperada of esperadas) {

        const coincidencias = productor.companias.filter(
            compania =>
                compania.aseguradoraId === esperada.aseguradoraId
        );

        const compania = coincidencias[0];

        if (
            coincidencias.length !== 1 ||
            !compania ||
            compania.estado !== "PROPIO" ||
            compania.codigos.length !== 1 ||
            compania.codigos[0] !== esperada.codigo
        ) {

            throw new Error(
                `Vinculación inicial inesperada: ` +
                `${esperada.aseguradoraId} - ${esperada.codigo}.`
            );
        }
    }
}

/**
 * Verifica que Claudia Petray conserve su atención directa
 * y no haya sido incorporada a la jerarquía de Alcalde.
 *
 * Su relación comercial corresponde a una recomendación,
 * no a una dependencia organizativa.
 */
function validarPetray(productores: PAS[]): void {

    const productor = productores.find(
        pas => pas.id === PETRAY_ID
    );

    if (
        !productor ||
        productor.matricula !== "82529" ||
        normalizarNombre(productor.nombre) !==
            normalizarNombre("PETRAY CLAUDIA") ||
        productor.estado !== "ACTIVO" ||
        productor.vinculo !== "ALCALDE JIMENA" ||
        productor.ejecutivaId !== EJECUTIVA_ALCALDE ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.productorSuperiorId !== null
    ) {

        throw new Error(
            "La configuración comercial de Claudia Petray cambió."
        );
    }
}

/**
 * Verifica que Blanco no se encuentre previamente registrado
 * por identificador, matrícula o nombre normalizado.
 */
function validarAltaBlanco(productores: PAS[]): void {

    const nombreEsperado = normalizarNombre(
        "ADRIAN ENRIQUE BLANCO"
    );

    const coincidencias = productores.filter(
        productor =>
            productor.id === BLANCO_ID ||
            productor.matricula === "81783" ||
            normalizarNombre(productor.nombre) === nombreEsperado
    );

    if (coincidencias.length > 0) {

        throw new Error(
            "Adrián Enrique Blanco ya posee un registro " +
            "o una posible coincidencia en Firestore."
        );
    }
}

/**
 * Verifica que los referentes de los subcódigos no posean
 * registros PAS coincidentes por nombre normalizado.
 *
 * Una coincidencia requiere revisión manual antes de
 * incorporar el subcódigo al documento del organizador.
 */
function validarReferentesSubcodigos(
    productores: PAS[]
): void {

    for (const subcodigo of SUBCODIGOS) {

        if (!subcodigo.referente) {
            continue;
        }

        const nombre = normalizarNombre(subcodigo.referente);

        const coincidencias = productores.filter(
            productor =>
                normalizarNombre(productor.nombre) === nombre
        );

        if (coincidencias.length > 0) {

            throw new Error(
                `Se encontró un PAS coincidente con el referente ` +
                `del subcódigo ${subcodigo.codigo}: ` +
                `${subcodigo.referente}.`
            );
        }
    }
}

/**
 * Verifica que los diez códigos de RUS a incorporar
 * permanezcan sin asignar en Firestore.
 *
 * Incluye los ocho subcódigos, el código propio adicional
 * de Alcalde y el código de Adrián Enrique Blanco.
 */
function validarCodigosDisponibles(
    productores: PAS[]
): void {

    const codigosNuevos = [
        "4568",
        "15342",
        ...SUBCODIGOS.map(subcodigo => subcodigo.codigo)
    ];

    if (new Set(codigosNuevos).size !== codigosNuevos.length) {

        throw new Error(
            "La configuración contiene códigos repetidos."
        );
    }

    for (const codigo of codigosNuevos) {

        const titulares = productores.filter(
            productor => productor.companias.some(
                compania =>
                    compania.aseguradoraId === "rio-uruguay" &&
                    compania.codigos.some(
                        registrado => registrado.trim() === codigo
                    )
            )
        );

        if (titulares.length > 0) {

            throw new Error(
                `El código RUS ${codigo} ya está asignado a: ` +
                titulares.map(titular => titular.nombre).join(", ")
            );
        }
    }
}

// ============================================================
// CONSTRUCCIÓN DE VINCULACIONES COMERCIALES
// ============================================================

/**
 * Construye un registro comercial independiente para cada
 * subcódigo de RUS perteneciente a Alcalde.
 *
 * La conservación de los siete códigos originales fue
 * confirmada comercialmente, pero su utilización actual
 * no fue verificada de manera individual.
 *
 * El código 15547 posee confirmación expresa de uso actual.
 */
function construirSubcodigo(
    subcodigo: SubcodigoAlcalde
): CodigoAseguradora {

    const observaciones = [
        `Manfredi y Alcalde S.R.L. CTA ${subcodigo.cuenta}.`
    ];

    if (subcodigo.referente) {

        observaciones.push(
            `Referente según Excel: ${subcodigo.referente}.`
        );
    }

    if (subcodigo.filaOrigen !== null) {

        observaciones.push(
            `Hoja SubCodigos Alcalde, fila ${subcodigo.filaOrigen}.`
        );
    }

    if (subcodigo.usoActualConfirmado) {

        observaciones.push(
            "Subcódigo actualmente utilizado, según " +
            "confirmación comercial del 01/12/2026."
        );

    } else {

        observaciones.push(
            "Conservación confirmada comercialmente el " +
            "01/12/2026. Utilización actual no verificada " +
            "individualmente."
        );
    }

    return {
        aseguradoraId: "rio-uruguay",
        codigos: [subcodigo.codigo],
        estado: "SUBCODIGO",
        valorOriginal: subcodigo.codigo,
        observacion: observaciones.join(" ")
    };
}

/**
 * Construye las vinculaciones definitivas de Alcalde.
 *
 * Conserva los registros originales y agrega el código
 * propio 4568 al registro RUS existente.
 *
 * Los ocho subcódigos se incorporan como registros
 * independientes para preservar su trazabilidad comercial.
 */
function construirCompaniasAlcalde(
    productor: PAS
): CodigoAseguradora[] {

    const companiasActualizadas = productor.companias.map(
        (compania): CodigoAseguradora => {

            if (compania.aseguradoraId !== "rio-uruguay") {

                return compania;
            }

            const observacion = [
                compania.observacion,
                "Código propio adicional 4568 confirmado " +
                "comercialmente el 01/12/2026. Según información " +
                "comercial, no registra cartera desde 2022."
            ]
                .filter(Boolean)
                .join(" | ");

            return {
                ...compania,
                codigos: [...compania.codigos, "4568"],
                observacion
            };
        }
    );

    const subcodigos = SUBCODIGOS.map(
        construirSubcodigo
    );

    return [
        ...companiasActualizadas,
        ...subcodigos
    ];
}

/**
 * Construye el nuevo PAS correspondiente a Adrián Enrique Blanco.
 *
 * Su matrícula proviene del Excel y su código comercial
 * coincide con el catálogo activo de RUS.
 *
 * La gestión directa por Alcalde fue confirmada comercialmente.
 * El estado ACTIVO y la clasificación PROPIO se adoptan
 * a partir de la información disponible en ambas fuentes.
 *
 * Los datos personales y comerciales desconocidos
 * permanecen sin informar.
 */
function construirBlanco(): PAS {

    return {
        id: BLANCO_ID,
        nombre: "ADRIAN ENRIQUE BLANCO",
        matricula: "81783",
        estado: "ACTIVO",

        clasificacion: null,
        vinculo: "ALCALDE",
        actividadPrincipal: null,

        tieneRC: null,
        estadoRC: "DESCONOCIDO",

        ejecutivaId: null,
        tipoGestion: "GESTIONADO_POR_ORGANIZADOR",
        productorSuperiorId: ALCALDE_ID,

        contacto: {},

        companias: [
            {
                aseguradoraId: "rio-uruguay",
                codigos: ["15342"],
                estado: "PROPIO",
                valorOriginal: "15342",
                observacion:
                    "Código identificado en la planilla comercial " +
                    "y en el catálogo activo de RUS."
            }
        ],

        otrasCompanias: [],

        particularidades:
            "Productor incorporado desde la hoja SubCodigos " +
            "Alcalde. Atención directa por Alcalde confirmada " +
            "comercialmente el 01/12/2026.",

        origen: "EXCEL",
        filaOrigen: 16
    };
}

// ============================================================
// PLAN DE MIGRACIÓN
// ============================================================

/**
 * Construye un plan atómico compuesto por el alta de Blanco
 * y la actualización versionada de Alcalde.
 *
 * No modifica las asignaciones de ejecutivas existentes
 * ni elimina documentos de la colección.
 */
function construirPlan(
    registroAlcalde: PASVersionado
): PlanMigracionPAS {

    const companias = construirCompaniasAlcalde(
        registroAlcalde.productor
    );

    const alcaldeResultante: PAS = {
        ...registroAlcalde.productor,
        companias
    };

    const blanco = construirBlanco();

    if (!esPASValido(alcaldeResultante)) {

        throw new Error(
            "La actualización genera un PAS inválido para Alcalde."
        );
    }

    if (!esPASValido(blanco)) {

        throw new Error(
            "La estructura del nuevo PAS Blanco es inválida."
        );
    }

    return {
        altas: [blanco],
        actualizaciones: [
            {
                id: ALCALDE_ID,
                cambios: {
                    companias
                },
                versionEsperada: registroAlcalde.version
            }
        ]
    };
}

/**
 * Proyecta el estado final de la colección aplicando
 * el plan exclusivamente en memoria.
 */
function proyectarProductores(
    productores: PAS[],
    plan: PlanMigracionPAS
): PAS[] {

    const actualizaciones = new Map(
        plan.actualizaciones.map(
            actualizacion => [
                actualizacion.id,
                actualizacion.cambios
            ]
        )
    );

    const existentes = productores.map(productor => {

        const cambios = actualizaciones.get(productor.id);

        return cambios
            ? {
                ...productor,
                ...cambios
            }
            : productor;
    });

    return [
        ...existentes,
        ...plan.altas
    ];
}

// ============================================================
// VALIDACIÓN DE LA PROYECCIÓN
// ============================================================

/**
 * Verifica la integridad estructural de los productores
 * y de sus relaciones jerárquicas.
 *
 * Detecta superiores inexistentes, productores gestionados
 * sin superior, asignaciones incompatibles y ciclos.
 */
function validarRelacionesOrganizativas(
    productores: PAS[]
): void {

    const porId = new Map(
        productores.map(
            productor => [productor.id, productor]
        )
    );

    if (porId.size !== productores.length) {

        throw new Error(
            "Existen identificadores PAS duplicados."
        );
    }

    for (const productor of productores) {

        const id = productor.id;

        if (!esPASValido(productor)) {

            throw new Error(
                `Estructura PAS inválida: ${id}.`
            );
        }

        if (
            productor.tipoGestion === "EJECUTIVA_ASIGNADA" &&
            !productor.ejecutivaId
        ) {

            throw new Error(
                `Productor sin ejecutiva asignada: ${id}.`
            );
        }

        if (
            productor.tipoGestion !== "EJECUTIVA_ASIGNADA" &&
            productor.ejecutivaId !== null
        ) {

            throw new Error(
                `Asignación de ejecutiva incompatible: ${id}.`
            );
        }

        if (
            productor.tipoGestion ===
                "GESTIONADO_POR_ORGANIZADOR" &&
            !productor.productorSuperiorId
        ) {

            throw new Error(
                `Productor gestionado sin superior: ${id}.`
            );
        }

        const visitados = new Set<string>([id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {

                throw new Error(
                    `Dependencia organizativa circular: ${id}.`
                );
            }

            visitados.add(superiorId);

            const superior = porId.get(superiorId);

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
                    `Productor activo con superior no activo: ${id}.`
                );
            }

            superiorId = superior.productorSuperiorId;
        }
    }
}

/**
 * Verifica que el plan produzca exactamente las variaciones
 * previstas para la organización de Alcalde.
 */
function validarProyeccion(
    productores: PAS[],
    plan: PlanMigracionPAS
): void {

    if (
        plan.altas.length !== 1 ||
        plan.actualizaciones.length !== 1
    ) {

        throw new Error(
            "Cantidad inesperada de operaciones."
        );
    }

    if (productores.length !== TOTAL_PAS_ESPERADO + 1) {

        throw new Error(
            "Cantidad proyectada de productores incorrecta."
        );
    }

    if (
        contarCodigos(productores) !==
        TOTAL_CODIGOS_ESPERADO + 10
    ) {

        throw new Error(
            "Cantidad proyectada de códigos incorrecta."
        );
    }

    if (
        contarVinculaciones(productores) !==
        TOTAL_VINCULACIONES_ESPERADO + 9
    ) {

        throw new Error(
            "Cantidad proyectada de vinculaciones incorrecta."
        );
    }

    if (
        contarPorTipoGestion(
            productores,
            "GESTIONADO_POR_ORGANIZADOR"
        ) !== TOTAL_GESTIONADOS_ESPERADO + 1
    ) {

        throw new Error(
            "Cantidad proyectada de PAS gestionados incorrecta."
        );
    }

    if (
        contarPorTipoGestion(
            productores,
            "EJECUTIVA_ASIGNADA"
        ) !== TOTAL_DIRECTOS_ESPERADO
    ) {

        throw new Error(
            "Se alteraron las asignaciones directas de ejecutivas."
        );
    }

    const gestionadosPorAlcalde = productores.filter(
        productor =>
            productor.productorSuperiorId === ALCALDE_ID &&
            productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
    );

    if (
        gestionadosPorAlcalde.length !== 1 ||
        gestionadosPorAlcalde[0]?.id !== BLANCO_ID
    ) {

        throw new Error(
            "La organización proyectada de Alcalde es incorrecta."
        );
    }

    validarPetray(productores);
    validarCodigosComerciales(productores);
    validarRelacionesOrganizativas(productores);
}

// ============================================================
// PRESENTACIÓN DE RESULTADOS
// ============================================================

/**
 * Presenta los cambios comerciales y las cantidades
 * proyectadas antes de realizar cualquier escritura.
 */
function mostrarPlan(
    alcalde: PAS,
    actuales: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("ACTUALIZACIÓN DE MANFREDI Y ALCALDE");
    console.log("========================================");

    console.log("\nCOMPAÑÍAS ACTUALES:");

    console.dir(alcalde.companias, { depth: null });

    console.log("\nCOMPAÑÍAS PROYECTADAS:");

    console.dir(
        plan.actualizaciones[0]?.cambios.companias,
        { depth: null }
    );

    console.log("\n========================================");
    console.log("NUEVO PRODUCTOR");
    console.log("========================================");

    console.dir(plan.altas[0], { depth: null });

    console.log("\nRESUMEN DE SUBCÓDIGOS:");

    console.table(
        SUBCODIGOS.map(subcodigo => ({
            codigo: subcodigo.codigo,
            cuenta: subcodigo.cuenta,
            referente: subcodigo.referente ?? "No informado",
            usoActual: subcodigo.usoActualConfirmado
                ? "Confirmado"
                : "No verificado"
        }))
    );

    console.log("\nRESUMEN DE LA MIGRACIÓN:");

    console.table([
        {
            indicador: "Productores",
            actual: actuales.length,
            proyectado: proyectados.length
        },
        {
            indicador: "Códigos comerciales",
            actual: contarCodigos(actuales),
            proyectado: contarCodigos(proyectados)
        },
        {
            indicador: "Vinculaciones",
            actual: contarVinculaciones(actuales),
            proyectado: contarVinculaciones(proyectados)
        },
        {
            indicador: "Gestionados por organizador",
            actual: contarPorTipoGestion(
                actuales,
                "GESTIONADO_POR_ORGANIZADOR"
            ),
            proyectado: contarPorTipoGestion(
                proyectados,
                "GESTIONADO_POR_ORGANIZADOR"
            )
        },
        {
            indicador: "Ejecutiva asignada",
            actual: contarPorTipoGestion(
                actuales,
                "EJECUTIVA_ASIGNADA"
            ),
            proyectado: contarPorTipoGestion(
                proyectados,
                "EJECUTIVA_ASIGNADA"
            )
        }
    ]);

    console.log("Altas:", plan.altas.length);
    console.log("Actualizaciones:", plan.actualizaciones.length);

    console.log(
        "Total de operaciones:",
        plan.altas.length + plan.actualizaciones.length
    );

    console.log("Claudia Petray: SIN MODIFICACIONES");
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la migración de la organización Alcalde.
 *
 * Por defecto realiza una simulación completa.
 * La persistencia requiere el argumento explícito --aplicar.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN ORGANIZACIÓN ALCALDE");
    console.log(
        "MODO:",
        APLICAR ? "APLICACIÓN" : "SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const registros =
        await repository.obtenerTodosVersionados();

    const productores = registros.map(
        registro => registro.productor
    );

    // Verifica que la colección conserve el estado auditado.
    validarEstadoInicial(productores);

    const registroAlcalde = obtenerAlcalde(registros);

    validarCompaniasAlcalde(registroAlcalde.productor);
    validarPetray(productores);
    validarAltaBlanco(productores);
    validarReferentesSubcodigos(productores);
    validarCodigosDisponibles(productores);

    // Construye y valida la totalidad del plan en memoria.
    const plan = construirPlan(registroAlcalde);

    const proyectados = proyectarProductores(
        productores,
        plan
    );

    validarProyeccion(proyectados, plan);

    mostrarPlan(
        registroAlcalde.productor,
        productores,
        proyectados,
        plan
    );

    if (!APLICAR) {

        console.log("\n========================================");
        console.log("SIMULACIÓN FINALIZADA CORRECTAMENTE");
        console.log("No se realizaron escrituras en Firestore.");
        console.log("========================================");

        return;
    }

    // El repositorio aplica ambas operaciones atómicamente.
    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA");
    console.log("========================================");

    console.table([resultado]);

    console.log(
        "\nEjecutar las auditorías generales para verificar " +
        "el estado final de la colección."
    );
}

main().catch(error => {

    console.error(
        "Error durante la migración de Alcalde:",
        error
    );

    process.exitCode = 1;
});
