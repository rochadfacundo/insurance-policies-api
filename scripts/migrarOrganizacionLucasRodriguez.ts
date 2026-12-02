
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
// CONFIGURACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const LUCAS_ID = "excel-mat-84968";
const JORGE_ID = "excel-mat-54396";
const JESSICA_ID = "jessica-tassone";

const RUS = "rio-uruguay";
const RIVADAVIA = "rivadavia";
const DIGNA = "digna";
const ATM = "atm";

const FECHA_CONFIRMACION = "02/12/2026";

const OBSERVACION_ORGANIZACION =
    "Organización comercial compartida por Jorge y Lucas Rodríguez. " +
    "Lucas actúa como referente técnico de las relaciones organizativas, " +
    "sin establecer subordinación entre ambos organizadores.";

const ESTADO_INICIAL = {
    productores: 331,
    codigos: 736,
    vinculaciones: 1154,
    gestionados: 20,
    directos: 309,
    jessica: 51
};

// ============================================================
// MODELOS Y CONSTRUCCIÓN DE CÓDIGOS
// ============================================================

/**
 * Información comercial necesaria para incorporar
 * un productor de la organización Rodríguez.
 */
interface NuevoProductorRodriguez {

    nombre: string;
    matricula: string;
    filaOrigen: number;
    companias: CodigoAseguradora[];
    particularidades?: string;
}

/**
 * Construye un registro de aseguradora con código propio.
 *
 * La titularidad se fundamenta en la planilla comercial
 * y las confirmaciones recibidas durante la auditoría.
 */
function propio(
    aseguradoraId: string,
    codigo: string,
    observacion?: string
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [codigo],
        estado: "PROPIO",
        valorOriginal: codigo,
        observacion: observacion ??
            `Código informado en Excel y confirmado comercialmente el ${FECHA_CONFIRMACION}.`
    };
}

/**
 * Construye un registro de subcódigo conservando
 * su referencia y particularidad comercial.
 */
function subcodigo(
    aseguradoraId: string,
    codigo: string,
    observacion: string
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [codigo],
        estado: "SUBCODIGO",
        valorOriginal: codigo,
        observacion
    };
}

/**
 * Representa una situación comercial sin código operativo.
 *
 * El valor original se conserva como antecedente,
 * pero no participa de las asociaciones de cartera.
 */
function sinCodigoOperativo(
    aseguradoraId: string,
    estado: "PENDIENTE" | "SIN_CODIGO" | "OTRA_ORGANIZACION",
    valorOriginal: string,
    observacion: string
): CodigoAseguradora {

    return {
        aseguradoraId,
        codigos: [],
        estado,
        valorOriginal,
        observacion
    };
}

// ============================================================
// PRODUCTORES A INCORPORAR
// ============================================================

const NUEVOS_PRODUCTORES: NuevoProductorRodriguez[] = [
    {
        nombre: "RODRIGUEZ JORGE",
        matricula: "54396",
        filaOrigen: 2,
        companias: [
            propio(RUS, "13517", "Cuenta 1 según catálogo RUS."),
            subcodigo(
                RUS,
                "13778",
                "Cuenta 2 de Jorge Rodríguez. Referente: Nicolás Gonzalo Riobo. " +
                `Modalidad de subcódigo confirmada el ${FECHA_CONFIRMACION}. ` +
                "Utilización actual no verificada."
            ),
            propio(RIVADAVIA, "26391"),
            subcodigo(
                RIVADAVIA,
                "26478",
                "Subcódigo utilizado por Nicolás Gonzalo Riobo. " +
                `Modalidad confirmada el ${FECHA_CONFIRMACION}. ` +
                "Utilización actual no verificada."
            ),
            propio(
                DIGNA,
                "41046",
                "Código informado en Excel. Clasificación propia inferida " +
                "de la confirmación comercial general."
            ),
            propio(
                DIGNA,
                "41044",
                "Código informado en Excel. Clasificación propia inferida " +
                "de la confirmación comercial general."
            ),
            subcodigo(
                DIGNA,
                "41098",
                "Identificado como subcódigo en la fila 16 de la planilla."
            ),
            {
                ...propio(
                    ATM,
                    "14493",
                    `Titularidad de Jorge confirmada comercialmente el ${FECHA_CONFIRMACION}. ` +
                    "Anteriormente registrado de manera incorrecta en Lucas Rodríguez."
                ),
                valorOriginal: "14493- ORG"
            }
        ],
        particularidades: OBSERVACION_ORGANIZACION
    },
    {
        nombre: "RODRIGUEZ PABLO EDUARDO",
        matricula: "83461",
        filaOrigen: 3,
        companias: [
            propio(RUS, "13521"),
            propio(RIVADAVIA, "26408"),
            propio(DIGNA, "41050"),
            propio(ATM, "15115")
        ],
        particularidades:
            "Identidad diferenciada de Juan Pablo Rodríguez. " +
            "No corresponden los códigos RUS 16327 ni Mercantil Andina 86326."
    },
    {
        nombre: "DENISIEJKO BEATRIZ",
        matricula: "19433",
        filaOrigen: 4,
        companias: [
            propio(RUS, "13526"),
            propio(RIVADAVIA, "26421")
        ]
    },
    {
        nombre: "CAMPANELLA GUIDO GERMAN",
        matricula: "89275",
        filaOrigen: 6,
        companias: [
            propio(
                RUS,
                "13509",
                "Cuenta 1 según catálogo RUS. Clasificación propia inferida. " +
                `Conservación confirmada el ${FECHA_CONFIRMACION}.`
            ),
            subcodigo(
                RUS,
                "14157",
                "Cuenta 2 según catálogo RUS. Clasificación como subcódigo inferida. " +
                `Conservación confirmada el ${FECHA_CONFIRMACION}.`
            ),
            subcodigo(
                RUS,
                "14158",
                "Cuenta 3 según catálogo RUS. Clasificación como subcódigo inferida. " +
                `Conservación confirmada el ${FECHA_CONFIRMACION}.`
            )
        ],
        particularidades:
            "Filas 6, 7 y 8 consolidadas. " +
            "Referencia de subcódigo ATM posiblemente errónea, " +
            "según información comercial. No se incorpora código ATM."
    },
    {
        nombre: "ARAMBURU ALEJANDRO DANIEL",
        matricula: "45314",
        filaOrigen: 9,
        companias: [
            propio(RUS, "14089"),
            propio(ATM, "15118")
        ]
    },
    {
        nombre: "MARSIGLIA ANALIA",
        matricula: "57110",
        filaOrigen: 10,
        companias: [
            propio(RUS, "14275"),
            propio(RIVADAVIA, "26458")
        ]
    },
    {
        nombre: "URIZ LENSINA JUAN PABLO",
        matricula: "91235",
        filaOrigen: 11,
        companias: [
            sinCodigoOperativo(
                ATM,
                "SIN_CODIGO",
                "2023-03-29",
                `Apertura de código no realizada, según confirmación del ${FECHA_CONFIRMACION}. ` +
                "La celda original contiene una fecha."
            )
        ]
    },
    {
        nombre: "LARRINGANDIERE NADIA",
        matricula: "70312",
        filaOrigen: 12,
        companias: [
            sinCodigoOperativo(
                RUS,
                "OTRA_ORGANIZACION",
                "14972",
                `El código ya no pertenece a nuestra organización, según confirmación del ${FECHA_CONFIRMACION}. ` +
                "Se conserva exclusivamente como antecedente comercial."
            )
        ],
        particularidades:
            "Estado del PAS mantenido como activo de manera provisional. " +
            "La salida del código RUS no implica necesariamente la baja del productor."
    },
    {
        nombre: "PATRICIA OLGA MOISES",
        matricula: "65116",
        filaOrigen: 13,
        companias: [
            propio(RUS, "15681")
        ]
    },
    {
        nombre: "TOMASSI EMANUEL",
        matricula: "106646",
        filaOrigen: 14,
        companias: [
            propio(RIVADAVIA, "26495"),
            propio(DIGNA, "41056"),
            sinCodigoOperativo(
                ATM,
                "SIN_CODIGO",
                "2025-04-11",
                `Apertura de código no realizada, según confirmación del ${FECHA_CONFIRMACION}. ` +
                "La celda original contiene una fecha."
            )
        ]
    },
    {
        nombre: "SUAREZ MATIAS",
        matricula: "54457",
        filaOrigen: 17,
        companias: [
            propio(ATM, "15114")
        ]
    },
    {
        nombre: "AGUERO CENTURION PABLO",
        matricula: "88760",
        filaOrigen: 18,
        companias: [
            sinCodigoOperativo(
                RIVADAVIA,
                "PENDIENTE",
                "Pendiente",
                `Apertura pendiente confirmada el ${FECHA_CONFIRMACION}.`
            )
        ]
    }
];

// ============================================================
// FUNCIONES DE VALIDACIÓN
// ============================================================

/**
 * Normaliza nombres independientemente de su orden,
 * capitalización y signos de puntuación.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .sort()
        .join(" ");
}

/**
 * Comprueba posibles coincidencias de identidad.
 *
 * Permite detectar nombres adicionales en registros
 * que podrían representar a una misma persona.
 */
function coincideNombre(a: string, b: string): boolean {

    const partesA = normalizarNombre(a).split(" ").filter(Boolean);
    const partesB = normalizarNombre(b).split(" ").filter(Boolean);

    if (partesA.length < 2 || partesB.length < 2) {
        return false;
    }

    return (
        partesA.every(parte => partesB.includes(parte)) ||
        partesB.every(parte => partesA.includes(parte))
    );
}

/**
 * Calcula los indicadores generales de la colección.
 */
function obtenerIndicadores(productores: PAS[]) {

    return {
        productores: productores.length,

        codigos: productores.reduce(
            (total, productor) =>
                total + productor.companias.reduce(
                    (cantidad, compania) =>
                        cantidad + compania.codigos.length,
                    0
                ),
            0
        ),

        vinculaciones: productores.reduce(
            (total, productor) =>
                total + productor.companias.length,
            0
        ),

        gestionados: productores.filter(
            productor =>
                productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
        ).length,

        directos: productores.filter(
            productor =>
                productor.tipoGestion === "EJECUTIVA_ASIGNADA"
        ).length,

        jessica: productores.filter(
            productor =>
                productor.tipoGestion === "EJECUTIVA_ASIGNADA" &&
                productor.ejecutivaId === JESSICA_ID
        ).length
    };
}

/**
 * Comprueba que la colección conserve el estado auditado
 * después de la migración de Alcalde.
 */
function validarEstadoInicial(productores: PAS[]): void {

    const actual = obtenerIndicadores(productores);

    for (const clave of Object.keys(ESTADO_INICIAL) as
        (keyof typeof ESTADO_INICIAL)[]) {

        if (actual[clave] !== ESTADO_INICIAL[clave]) {

            throw new Error(
                `Estado inicial inesperado para ${clave}. ` +
                `Esperado: ${ESTADO_INICIAL[clave]}. ` +
                `Actual: ${actual[clave]}.`
            );
        }
    }
}

/**
 * Garantiza que cada código comercial esté registrado
 * una única vez dentro de su aseguradora.
 *
 * La validación se aplica tanto al estado inicial
 * como a la colección proyectada.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const indice = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId}:${codigo.trim()}`;

                const titular = indice.get(clave);

                if (titular !== undefined) {

                    throw new Error(
                        `Código duplicado: ${clave}. ` +
                        `Productores: ${titular} y ${productor.id}.`
                    );
                }

                indice.set(clave, productor.id);
            }
        }
    }
}

/**
 * Recupera y valida el documento versionado de Lucas.
 *
 * Impide modificarlo si su identidad, gestión o códigos
 * difieren del estado previamente auditado.
 */
function obtenerLucas(
    versionados: PASVersionado[]
): PASVersionado {

    const coincidencias = versionados.filter(registro =>
            registro.productor.id === LUCAS_ID ||
            registro.productor.matricula === "84968"
    );

    if (coincidencias.length !== 1) {

        throw new Error(
            "No existe una identificación única de Lucas Rodríguez."
        );
    }

    const registro = coincidencias[0];

    // Garantiza la existencia del registro antes de acceder
    // a los datos del productor y su versión en Firestore.
    if (!registro) {
    
        throw new Error(
            "No se pudo recuperar el registro de Lucas Rodríguez."
        );
    }
    
    const lucas = registro.productor;

    if (
        lucas.id !== LUCAS_ID ||
        lucas.matricula !== "84968" ||
        normalizarNombre(lucas.nombre) !==
            normalizarNombre("RODRIGUEZ LUCAS") ||
        lucas.estado !== "ACTIVO" ||
        lucas.clasificacion !== "DESARROLLO" ||
        lucas.vinculo !== "DIRECTO" ||
        lucas.ejecutivaId !== JESSICA_ID ||
        lucas.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        lucas.productorSuperiorId != null
    ) {

        throw new Error(
            "Lucas Rodríguez no conserva el estado comercial auditado."
        );
    }

    const tieneCodigo = (
        aseguradoraId: string,
        codigo: string
    ): boolean => {

        return lucas.companias.some(
            compania =>
                compania.aseguradoraId === aseguradoraId &&
                compania.estado === "PROPIO" &&
                compania.codigos.length === 1 &&
                compania.codigos[0] === codigo
        );
    };

    if (
        lucas.companias.length !== 2 ||
        !tieneCodigo(RUS, "13512") ||
        !tieneCodigo(ATM, "14493")
    ) {

        throw new Error(
            "Los códigos actuales de Lucas difieren de la auditoría."
        );
    }

    return registro;
}

/**
 * Comprueba que los nuevos productores no existan
 * previamente por identificador, matrícula o nombre.
 */
function validarAltas(
    altas: PAS[],
    existentes: PAS[]
): void {

    const ids = new Set<string>();
    const matriculas = new Set<string>();

    for (const alta of altas) {

        const id = alta.id;
        const matricula = alta.matricula;

        if (
            !matricula ||
            ids.has(id) ||
            matriculas.has(matricula)
        ) {

            throw new Error(
                `Alta duplicada o matrícula inválida: ${id}.`
            );
        }

        const coincidencias = existentes.filter(
            productor =>
                productor.id === id ||
                productor.matricula === matricula ||
                coincideNombre(productor.nombre, alta.nombre)
        );

        if (coincidencias.length > 0) {

            throw new Error(
                `El productor ${id} presenta coincidencias en Firestore: ` +
                coincidencias.map(productor => productor.id).join(", ")
            );
        }

        if (!esPASValido(alta)) {

            throw new Error(
                `Estructura inválida para el nuevo PAS: ${id}.`
            );
        }

        ids.add(id);
        matriculas.add(matricula);
    }
}

/**
 * Valida la integridad de las relaciones organizativas
 * de toda la colección proyectada.
 *
 * Comprueba asignaciones, existencia de superiores
 * y ausencia de referencias circulares.
 */
function validarRelacionesOrganizativas(
    productores: PAS[]
): void {

    const indice = new Map(
        productores.map(productor => [productor.id, productor])
    );

    if (indice.size !== productores.length) {

        throw new Error("Existen identificadores PAS duplicados.");
    }

    for (const productor of productores) {

        const id = productor.id;

        if (!esPASValido(productor)) {

            throw new Error(`PAS inválido: ${id}.`);
        }

        if (
            productor.tipoGestion === "EJECUTIVA_ASIGNADA" &&
            !productor.ejecutivaId
        ) {

            throw new Error(`PAS sin ejecutiva asignada: ${id}.`);
        }

        if (
            productor.tipoGestion !== "EJECUTIVA_ASIGNADA" &&
            productor.ejecutivaId !== null
        ) {

            throw new Error(`Asignación incompatible: ${id}.`);
        }

        if (
            productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR" &&
            !productor.productorSuperiorId
        ) {

            throw new Error(`PAS sin organizador: ${id}.`);
        }

        const visitados = new Set<string>([id]);

        let superiorId = productor.productorSuperiorId;

        while (superiorId) {

            if (visitados.has(superiorId)) {

                throw new Error(
                    `Relación organizativa circular: ${id}.`
                );
            }

            visitados.add(superiorId);

            const superior = indice.get(superiorId);

            if (!superior) {

                throw new Error(
                    `Organizador inexistente: ${superiorId}.`
                );
            }

            if (
                productor.estado === "ACTIVO" &&
                superior.estado !== "ACTIVO"
            ) {

                throw new Error(
                    `Organizador no activo: ${superiorId}.`
                );
            }

            superiorId = superior.productorSuperiorId;
        }
    }
}

// ============================================================
// CONSTRUCCIÓN DE LA MIGRACIÓN
// ============================================================

/**
 * Construye un nuevo PAS respetando el modelo vigente.
 *
 * Jorge recibe una asignación directa a Jessica.
 * Los restantes productores se vinculan técnicamente
 * a Lucas como referente de la organización compartida.
 */
function construirPAS(
    datos: NuevoProductorRodriguez
): PAS {

    const esJorge = datos.matricula === "54396";

    return {
        id: `excel-mat-${datos.matricula}`,
        nombre: datos.nombre,
        matricula: datos.matricula,
        estado: "ACTIVO",
        clasificacion: null,
        vinculo: esJorge ? "DIRECTO" : "RODRIGUEZ",
        actividadPrincipal: null,
        tieneRC: null,
        estadoRC: "DESCONOCIDO",

        ejecutivaId: esJorge ? JESSICA_ID : null,

        tipoGestion: esJorge
            ? "EJECUTIVA_ASIGNADA"
            : "GESTIONADO_POR_ORGANIZADOR",

        productorSuperiorId: esJorge ? null : LUCAS_ID,

        contacto: {},
        companias: datos.companias,
        otrasCompanias: [],

        particularidades: [
            `Incorporado desde la hoja ORGANIZACION LUCAS RODRIGUEZ. ` +
            `Información comercial recibida el ${FECHA_CONFIRMACION}.`,

            esJorge
                ? null
                : "Atención comercial compartida por Jorge y Lucas Rodríguez.",

            datos.particularidades ?? null
        ].filter(Boolean).join(" "),

        origen: "EXCEL",
        filaOrigen: datos.filaOrigen
    };
}

/**
 * Regulariza las compañías de Lucas sin alterar
 * sus restantes datos comerciales.
 *
 * Conserva íntegramente el registro RUS existente.
 * El código ATM 14493 será trasladado a Jorge
 * mediante el mismo batch de migración.
 */
function construirCompaniasLucas(
    lucas: PAS
): CodigoAseguradora[] {

    return [
        ...lucas.companias.map(compania => {

            if (compania.aseguradoraId !== ATM) {

                return compania;
            }

            return {
                ...compania,
                codigos: ["15466"],
                valorOriginal: compania.valorOriginal ?? "14493",
                observacion: [
                    compania.observacion,
                    `Código propio 15466 confirmado el ${FECHA_CONFIRMACION}.`,
                    "El código 14493 correspondía a Jorge Rodríguez y fue reasignado."
                ].filter(Boolean).join(" ")
            };
        }),

        propio(DIGNA, "41054"),

        sinCodigoOperativo(
            RIVADAVIA,
            "PENDIENTE",
            "pendiente",
            `Apertura pendiente confirmada el ${FECHA_CONFIRMACION}.`
        )
    ];
}

/**
 * Genera un plan versionado que combina las nuevas altas
 * con la actualización del organizador existente.
 */
function construirPlan(
    versionados: PASVersionado[]
): PlanMigracionPAS {

    const existentes = versionados.map(
        registro => registro.productor
    );

    const registroLucas = obtenerLucas(versionados);
    const lucas = registroLucas.productor;

    const altas = NUEVOS_PRODUCTORES.map(construirPAS);

    validarAltas(altas, existentes);

    return {
        altas,
        actualizaciones: [
            {
                id: LUCAS_ID,
                versionEsperada: registroLucas.version,
                cambios: {
                    companias: construirCompaniasLucas(lucas),
                    particularidades: [
                        lucas.particularidades,
                        OBSERVACION_ORGANIZACION
                    ].filter(Boolean).join(" ")
                }
            }
        ]
    };
}

/**
 * Simula el estado final de la colección en memoria.
 *
 * No realiza escrituras en Firestore.
 */
function proyectarProductores(
    existentes: PAS[],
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

    return [
        ...existentes.map(productor => ({
            ...productor,
            ...actualizaciones.get(productor.id)
        })),
        ...plan.altas
    ];
}

/**
 * Comprueba los resultados esperados y las reglas
 * comerciales específicas de la organización Rodríguez.
 */
function validarProyeccion(
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    if (
        plan.altas.length !== 12 ||
        plan.actualizaciones.length !== 1
    ) {

        throw new Error("Cantidad de operaciones inesperada.");
    }

    validarCodigosComerciales(proyectados);
    validarRelacionesOrganizativas(proyectados);

    const indicadores = obtenerIndicadores(proyectados);

    if (
        indicadores.productores !== 343 ||
        indicadores.gestionados !== 31 ||
        indicadores.directos !== 310 ||
        indicadores.jessica !== 52
    ) {

        throw new Error(
            "La distribución proyectada no coincide con la esperada."
        );
    }

    const lucas = proyectados.find(
        productor => productor.id === LUCAS_ID
    );

    const jorge = proyectados.find(
        productor => productor.id === JORGE_ID
    );

    if (!lucas || !jorge) {

        throw new Error("No se encontraron ambos organizadores.");
    }

    for (const organizador of [lucas, jorge]) {

        if (
            organizador.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
            organizador.ejecutivaId !== JESSICA_ID ||
            organizador.productorSuperiorId != null
        ) {

            throw new Error(
                `Gestión incorrecta del organizador ${organizador.id}.`
            );
        }
    }

    const gestionados = proyectados.filter(
        productor =>
            productor.productorSuperiorId === LUCAS_ID &&
            productor.tipoGestion === "GESTIONADO_POR_ORGANIZADOR"
    );

    if (gestionados.length !== 11) {

        throw new Error(
            "La organización debe contener 11 productores gestionados."
        );
    }

    /**
     * Obtiene el titular proyectado de un código comercial.
     */
    const obtenerTitular = (
        aseguradoraId: string,
        codigo: string
    ): string | undefined => {

        return proyectados.find(
            productor =>
                productor.companias.some(
                    compania =>
                        compania.aseguradoraId === aseguradoraId &&
                        compania.codigos.includes(codigo)
                )
        )?.id;
    };

    if (
        obtenerTitular(ATM, "14493") !== JORGE_ID ||
        obtenerTitular(ATM, "15466") !== LUCAS_ID ||
        obtenerTitular(DIGNA, "41054") !== LUCAS_ID ||
        obtenerTitular(RUS, "13778") !== JORGE_ID ||
        obtenerTitular(RIVADAVIA, "26478") !== JORGE_ID
    ) {

        throw new Error(
            "La titularidad proyectada de los códigos es incorrecta."
        );
    }

    // Los códigos excluidos no deben formar parte
    // de ninguna nueva alta ni de la actualización.
    const modificados = [
        ...plan.altas,
        lucas
    ];

    const excluidos = [
        { aseguradoraId: RUS, codigo: "16327" },
        { aseguradoraId: "mercantil-andina", codigo: "86326" },
        { aseguradoraId: RUS, codigo: "14972" }
    ];

    for (const productor of modificados) {

        for (const excluido of excluidos) {

            if (
                productor.companias.some(
                    compania =>
                        compania.aseguradoraId === excluido.aseguradoraId &&
                        compania.codigos.includes(excluido.codigo)
                )
            ) {

                throw new Error(
                    `Código excluido incorporado: ${excluido.codigo}.`
                );
            }
        }
    }
}

// ============================================================
// PRESENTACIÓN DEL PLAN
// ============================================================

/**
 * Presenta las modificaciones y los indicadores
 * antes de autorizar cualquier escritura.
 */
function mostrarPlan(
    existentes: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    console.log("\n========================================");
    console.log("ACTUALIZACIÓN DE LUCAS RODRÍGUEZ");
    console.log("========================================");

    console.log("\nCOMPAÑÍAS ACTUALES:");

    console.dir(
        existentes.find(
            productor => productor.id === LUCAS_ID
        )?.companias,
        { depth: null }
    );

    console.log("\nCOMPAÑÍAS PROYECTADAS:");

    console.dir(
        proyectados.find(
            productor => productor.id === LUCAS_ID
        )?.companias,
        { depth: null }
    );

    console.log("\n========================================");
    console.log("NUEVOS PRODUCTORES");
    console.log("========================================");

    console.table(
        plan.altas.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            ejecutiva: productor.ejecutivaId,
            gestion: productor.tipoGestion,
            superior: productor.productorSuperiorId
        }))
    );

    for (const productor of plan.altas) {

        console.log(`\n${productor.nombre}`);

        console.dir(
            productor.companias,
            { depth: null }
        );
    }

    const actual = obtenerIndicadores(existentes);
    const proyectado = obtenerIndicadores(proyectados);

    console.log("\n========================================");
    console.log("RESUMEN DE LA MIGRACIÓN");
    console.log("========================================");

    console.table(
        (Object.keys(actual) as (keyof typeof actual)[])
            .map(indicador => ({
                indicador,
                actual: actual[indicador],
                proyectado: proyectado[indicador],
                diferencia:
                    proyectado[indicador] - actual[indicador]
            }))
    );

    console.log("Altas:", plan.altas.length);
    console.log("Actualizaciones:", plan.actualizaciones.length);

    console.log(
        "Total de operaciones:",
        plan.altas.length + plan.actualizaciones.length
    );
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la migración en modo simulación por defecto.
 *
 * La escritura requiere el argumento explícito --aplicar.
 * Todas las operaciones se realizan mediante el repositorio
 * versionado y su mecanismo de escritura atómica.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("MIGRACIÓN ORGANIZACIÓN RODRÍGUEZ");
    console.log(
        "MODO:",
        APLICAR ? "APLICACIÓN" : "SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const versionados =
        await repository.obtenerTodosVersionados();

    const existentes = versionados.map(
        registro => registro.productor
    );

    validarEstadoInicial(existentes);
    validarCodigosComerciales(existentes);

    const ejecutiva = await firestore
        .collection("ejecutivas")
        .doc(JESSICA_ID)
        .get();

    if (
        !ejecutiva.exists ||
        ejecutiva.data()?.activa !== true
    ) {

        throw new Error(
            "Jessica Tassone no existe o no está activa."
        );
    }

    const plan = construirPlan(versionados);

    const proyectados = proyectarProductores(
        existentes,
        plan
    );

    validarProyeccion(proyectados, plan);

    mostrarPlan(existentes, proyectados, plan);

    if (!APLICAR) {

        console.log("\n========================================");
        console.log("SIMULACIÓN FINALIZADA CORRECTAMENTE");
        console.log("========================================");
        console.log("No se realizaron escrituras en Firestore.");

        return;
    }

    const resultado = await repository.aplicarMigracion(
        plan
    );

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
        "Error durante la migración de la organización Rodríguez:",
        error
    );

    process.exitCode = 1;
});
