
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import * as fs from "fs";
import * as path from "path";

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";

// ============================================================
// MODELOS DE AUDITORÍA
// ============================================================

/**
 * Identifica la relación comercial informada en la planilla,
 * sin establecer todavía una jerarquía definitiva.
 */
type TipoVinculacion =
    | "PRINCIPAL"
    | "BAJO_ORGANIZADOR"
    | "REVISAR";

/**
 * Representa un código comercial identificado en el Excel.
 *
 * La observación conserva las particularidades del valor
 * original sin determinar automáticamente su clasificación.
 */
interface CodigoAuditoria {

    aseguradoraId: string;
    codigo: string;
    observacion?: string;
}

/**
 * Representa una persona incluida en la organización
 * comercial de Lucas Rodríguez.
 *
 * Consolida las filas repetidas correspondientes
 * a una misma persona.
 */
interface ProductorAuditoria {

    nombre: string;
    matricula: string | null;
    vinculacion: TipoVinculacion;
    filasOrigen: number[];
    codigos: CodigoAuditoria[];
    observaciones?: string[];
}

/**
 * Estructura de los productores registrados en los
 * catálogos locales de las aseguradoras.
 */
interface ProductorCatalogo {

    codigo: string | number;
    nombre: string;
    matricula?: string | number | null;
    estado_id?: string | number | null;
}

/**
 * Catálogo local utilizado para contrastar la identidad
 * y los códigos comerciales de los productores.
 */
interface CatalogoAuditoria {

    aseguradoraId: string;
    productores: ProductorCatalogo[];
}

// ============================================================
// CONFIGURACIÓN
// ============================================================

const ORGANIZADOR_ID = "excel-mat-84968";

const RUS = "rio-uruguay";
const MA = "mercantil-andina";
const RIVADAVIA = "rivadavia";
const DIGNA = "digna";
const ATM = "atm";

/**
 * Información relevada de la hoja ORGANIZACION LUCAS RODRIGUEZ.
 *
 * Los códigos se incorporan exclusivamente como referencias
 * de auditoría. No representan asignaciones definitivas.
 */
const PRODUCTORES: ProductorAuditoria[] = [
    {
        nombre: "LUCAS RODRIGUEZ",
        matricula: "84968",
        vinculacion: "PRINCIPAL",
        filasOrigen: [15],
        codigos: [
            { aseguradoraId: RUS, codigo: "13512" },
            { aseguradoraId: DIGNA, codigo: "41054" },
            { aseguradoraId: ATM, codigo: "15466" }
        ],
        observaciones: [
            "Rivadavia pendiente según Excel.",
            "Los tres códigos coinciden con los informados por Mica."
        ]
    },
    {
        nombre: "RODRIGUEZ JORGE",
        matricula: "54396",
        vinculacion: "REVISAR",
        filasOrigen: [2, 16],
        codigos: [
            { aseguradoraId: RUS, codigo: "13517" },
            { aseguradoraId: RIVADAVIA, codigo: "26391" },
            { aseguradoraId: RIVADAVIA, codigo: "26478" },
            { aseguradoraId: DIGNA, codigo: "41046" },
            { aseguradoraId: DIGNA, codigo: "41044" },
            {
                aseguradoraId: DIGNA,
                codigo: "41098",
                observacion: "Subcódigo según fila 16."
            },
            {
                aseguradoraId: ATM,
                codigo: "14493",
                observacion: "Valor original: 14493- ORG."
            }
        ],
        observaciones: [
            "Posible función de organizador.",
            "Comparte referencia Rivadavia 26478 con Riobo.",
            "Comisiones STANDAR según Excel."
        ]
    },
    {
        nombre: "RODRIGUEZ PABLO",
        matricula: "83461",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [3],
        codigos: [
            { aseguradoraId: RUS, codigo: "13521" },
            { aseguradoraId: RIVADAVIA, codigo: "26408" },
            { aseguradoraId: DIGNA, codigo: "41050" },
            { aseguradoraId: ATM, codigo: "15115" }
        ],
        observaciones: [
            "Comisiones STANDAR según Excel."
        ]
    },
    {
        nombre: "DENISIEJKO BEATRIZ",
        matricula: "19433",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [4],
        codigos: [
            { aseguradoraId: RUS, codigo: "13526" },
            { aseguradoraId: RIVADAVIA, codigo: "26421" }
        ],
        observaciones: [
            "Comisiones STANDAR según Excel."
        ]
    },
    {
        nombre: "RIOBO NICOLAS GONZALO",
        matricula: null,
        vinculacion: "REVISAR",
        filasOrigen: [5],
        codigos: [
            { aseguradoraId: RUS, codigo: "13778" },
            {
                aseguradoraId: RIVADAVIA,
                codigo: "26478",
                observacion: "SUB CODIGO según Excel."
            }
        ],
        observaciones: [
            "Matrícula no informada.",
            "Verificar identidad y relación con Jorge Rodríguez."
        ]
    },
    {
        nombre: "CAMPANELLA GUIDO GERMAN",
        matricula: "89275",
        vinculacion: "REVISAR",
        filasOrigen: [6, 7, 8],
        codigos: [
            { aseguradoraId: RUS, codigo: "13509" },
            { aseguradoraId: RUS, codigo: "14157" },
            { aseguradoraId: RUS, codigo: "14158" }
        ],
        observaciones: [
            "Tres códigos RUS informados en el Excel.",
            "ATM indica sub código en filas 7 y 8.",
            "No se informa un código numérico de ATM.",
            "Pendiente determinar titularidad y clasificación."
        ]
    },
    {
        nombre: "ARAMBURU ALEJANDRO DANIEL",
        matricula: "45314",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [9],
        codigos: [
            { aseguradoraId: RUS, codigo: "14089" },
            { aseguradoraId: ATM, codigo: "15118" }
        ]
    },
    {
        nombre: "MARSIGLIA ANALIA",
        matricula: "57110",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [10],
        codigos: [
            { aseguradoraId: RUS, codigo: "14275" },
            { aseguradoraId: RIVADAVIA, codigo: "26458" }
        ]
    },
    {
        nombre: "URIZ LENSINA JUAN PABLO",
        matricula: "91235",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [11],
        codigos: [],
        observaciones: [
            "ATM contiene una fecha interpretada por Excel.",
            "Valor mostrado: 28/03/2023 21:00 GMT-0300.",
            "Código comercial pendiente de verificación."
        ]
    },
    {
        nombre: "LARRINGANDIERE NADIA",
        matricula: "70312",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [12],
        codigos: [
            { aseguradoraId: RUS, codigo: "14972" }
        ]
    },
    {
        nombre: "PATRICIA OLGA MOISES",
        matricula: "65116",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [13],
        codigos: [
            { aseguradoraId: RUS, codigo: "15681" }
        ]
    },
    {
        nombre: "TOMASSI EMANUEL",
        matricula: "106646",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [14],
        codigos: [
            { aseguradoraId: RIVADAVIA, codigo: "26495" },
            { aseguradoraId: DIGNA, codigo: "41056" }
        ],
        observaciones: [
            "ATM contiene una fecha interpretada por Excel.",
            "Valor mostrado: 10/04/2025 21:00 GMT-0300.",
            "Código comercial pendiente de verificación."
        ]
    },
    {
        nombre: "SUAREZ MATIAS",
        matricula: "54457",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [17],
        codigos: [
            { aseguradoraId: ATM, codigo: "15114" }
        ]
    },
    {
        nombre: "AGUERO CENTURION PABLO",
        matricula: "88760",
        vinculacion: "BAJO_ORGANIZADOR",
        filasOrigen: [18],
        codigos: [],
        observaciones: [
            "Rivadavia pendiente según Excel."
        ]
    }
];

// ============================================================
// NORMALIZACIÓN
// ============================================================

/**
 * Normaliza nombres para comparar registros provenientes
 * de distintas fuentes, independientemente de sus tildes,
 * signos de puntuación y capitalización.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Compara nombres mediante sus componentes.
 *
 * Permite detectar diferencias en el orden de nombres
 * y apellidos, así como nombres adicionales.
 *
 * Una coincidencia constituye un candidato de auditoría,
 * no una confirmación definitiva de identidad.
 */
function coincideNombre(
    referencia: string,
    candidato: string
): boolean {

    const partesReferencia = normalizarNombre(referencia)
        .split(" ")
        .filter(Boolean);

    const partesCandidato = normalizarNombre(candidato)
        .split(" ")
        .filter(Boolean);

    if (
        partesReferencia.length < 2 ||
        partesCandidato.length < 2
    ) {
        return false;
    }

    const referenciaCompleta = partesReferencia.every(
        parte => partesCandidato.includes(parte)
    );

    const candidatoCompleto = partesCandidato.every(
        parte => partesReferencia.includes(parte)
    );

    return referenciaCompleta || candidatoCompleto;
}

/**
 * Normaliza códigos y matrículas provenientes de catálogos
 * que pueden utilizar valores numéricos o textuales.
 */
function normalizarIdentificador(
    valor: string | number | null | undefined
): string | null {

    if (valor === null || valor === undefined) {
        return null;
    }

    const resultado = String(valor).trim();

    return resultado || null;
}

// ============================================================
// CARGA DE CATÁLOGOS
// ============================================================

/**
 * Recupera un catálogo local y verifica que su estructura
 * principal corresponda a un listado de productores.
 */
function cargarCatalogo(
    aseguradoraId: string,
    rutaRelativa: string
): CatalogoAuditoria {

    const ruta = path.resolve(
        process.cwd(),
        rutaRelativa
    );

    if (!fs.existsSync(ruta)) {

        throw new Error(
            `No se encontró el catálogo: ${ruta}`
        );
    }

    const contenido: unknown = JSON.parse(
        fs.readFileSync(ruta, "utf8")
    );

    if (!Array.isArray(contenido)) {

        throw new Error(
            `Formato de catálogo inválido: ${ruta}`
        );
    }

    return {
        aseguradoraId,
        productores: contenido as ProductorCatalogo[]
    };
}

/**
 * Carga los catálogos disponibles de Mercantil Andina y RUS.
 *
 * Las demás aseguradoras serán auditadas mediante
 * los códigos registrados en Firestore.
 */
function cargarCatalogos(): CatalogoAuditoria[] {

    return [
        cargarCatalogo(
            MA,
            "src/companias/mercantil/models/data/productoresMA.json"
        ),
        cargarCatalogo(
            RUS,
            "src/companias/rus/data/productoresRus-matricula.json"
        )
    ];
}

// ============================================================
// BÚSQUEDAS DE COINCIDENCIAS
// ============================================================

/**
 * Determina si un PAS posee un código comercial específico
 * dentro de la aseguradora correspondiente.
 *
 * Incluye todos los estados comerciales registrados.
 */
function poseeCodigo(
    productor: PAS,
    referencia: CodigoAuditoria
): boolean {

    return productor.companias.some(
        compania =>
            compania.aseguradoraId ===
                referencia.aseguradoraId &&
            compania.codigos.some(
                codigo => codigo.trim() === referencia.codigo
            )
    );
}

/**
 * Busca coincidencias en un catálogo por nombre,
 * matrícula o código comercial.
 */
function buscarEnCatalogo(
    referencia: ProductorAuditoria,
    catalogo: CatalogoAuditoria
) {

    return catalogo.productores
        .map(productor => {

            const codigo = normalizarIdentificador(
                productor.codigo
            );

            const matricula = normalizarIdentificador(
                productor.matricula
            );

            const coincidePorNombre = coincideNombre(
                referencia.nombre,
                productor.nombre
            );

            const coincidePorMatricula =
                referencia.matricula !== null &&
                matricula === referencia.matricula;

            const coincidePorCodigo =
                referencia.codigos.some(
                    registro =>
                        registro.aseguradoraId ===
                            catalogo.aseguradoraId &&
                        registro.codigo === codigo
                );

            return {
                codigo,
                nombre: productor.nombre,
                matricula,
                estadoId: productor.estado_id ?? null,
                coincideNombre: coincidePorNombre,
                coincideMatricula: coincidePorMatricula,
                coincideCodigo: coincidePorCodigo
            };
        })
        .filter(
            productor =>
                productor.coincideNombre ||
                productor.coincideMatricula ||
                productor.coincideCodigo
        );
}

/**
 * Busca candidatos en Firestore utilizando la información
 * del Excel y las matrículas recuperadas de los catálogos.
 *
 * Las coincidencias se presentan para revisión manual.
 */
function buscarEnFirestore(
    referencia: ProductorAuditoria,
    productores: PAS[],
    matriculasCatalogos: Set<string>
): PAS[] {

    return productores.filter(productor => {

        const matricula = normalizarIdentificador(
            productor.matricula
        );

        const coincidePorNombre = coincideNombre(
            referencia.nombre,
            productor.nombre
        );

        const coincidePorMatricula =
            matricula !== null &&
            (
                matricula === referencia.matricula ||
                matriculasCatalogos.has(matricula)
            );

        const coincidePorCodigo =
            referencia.codigos.some(
                codigo => poseeCodigo(productor, codigo)
            );

        return (
            coincidePorNombre ||
            coincidePorMatricula ||
            coincidePorCodigo
        );
    });
}

/**
 * Recupera todos los registros que poseen un código
 * comercial determinado, incluyendo su estado y titular.
 */
function buscarTitularidad(
    referencia: CodigoAuditoria,
    productores: PAS[]
) {

    return productores.flatMap(productor =>

        productor.companias
            .filter(
                compania =>
                    compania.aseguradoraId ===
                        referencia.aseguradoraId &&
                    compania.codigos.some(
                        codigo =>
                            codigo.trim() === referencia.codigo
                    )
            )
            .map(compania => ({
                id: productor.id,
                nombre: productor.nombre,
                matricula: productor.matricula,
                estadoPAS: productor.estado,
                estadoCodigo: compania.estado,
                ejecutivaId: productor.ejecutivaId,
                superiorId: productor.productorSuperiorId
            }))
    );
}

// ============================================================
// AUDITORÍA INDIVIDUAL
// ============================================================

/**
 * Audita una persona de la organización mediante el cruce
 * de sus datos con los catálogos y la colección de PAS.
 *
 * No realiza modificaciones sobre ninguna fuente.
 */
function auditarProductor(
    referencia: ProductorAuditoria,
    productores: PAS[],
    catalogos: CatalogoAuditoria[]
): void {

    console.log("\n========================================");
    console.log("PRODUCTOR:", referencia.nombre);
    console.log("VINCULACIÓN:", referencia.vinculacion);
    console.log("MATRÍCULA EXCEL:", referencia.matricula);
    console.log("FILAS EXCEL:", referencia.filasOrigen);
    console.log("========================================");

    if (referencia.observaciones?.length) {

        console.log("\nOBSERVACIONES DEL EXCEL:");

        for (const observacion of referencia.observaciones) {

            console.log("-", observacion);
        }
    }

    const matriculasCatalogos = new Set<string>();

    const codigosAuditados = new Map<
        string,
        CodigoAuditoria
    >();

    for (const codigo of referencia.codigos) {

        codigosAuditados.set(
            `${codigo.aseguradoraId}:${codigo.codigo}`,
            codigo
        );
    }

    for (const catalogo of catalogos) {

        const coincidencias = buscarEnCatalogo(
            referencia,
            catalogo
        );

        console.log(
            `\nCATÁLOGO: ${catalogo.aseguradoraId}`
        );

        console.table(coincidencias);

        for (const coincidencia of coincidencias) {

            // Una coincidencia exclusiva por código no debe
            // extender automáticamente la identidad del PAS.
            if (
                coincidencia.matricula &&
                (
                    coincidencia.coincideNombre ||
                    coincidencia.coincideMatricula
                )
            ) {

                matriculasCatalogos.add(
                    coincidencia.matricula
                );
            }

            // También se auditan los códigos adicionales
            // descubiertos durante el cruce de catálogos.
            if (coincidencia.codigo) {

                const clave =
                    `${catalogo.aseguradoraId}:` +
                    coincidencia.codigo;

                if (!codigosAuditados.has(clave)) {

                    codigosAuditados.set(clave, {
                        aseguradoraId: catalogo.aseguradoraId,
                        codigo: coincidencia.codigo,
                        observacion:
                            "Código adicional encontrado en catálogo."
                    });
                }
            }
        }
    }

    console.log(
        "\nMatrículas encontradas en catálogos:",
        [...matriculasCatalogos]
    );

    const coincidenciasFirestore = buscarEnFirestore(
        referencia,
        productores,
        matriculasCatalogos
    );

    console.log("\nCOINCIDENCIAS EN FIRESTORE:");

    console.dir(
        coincidenciasFirestore.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            estado: productor.estado,
            clasificacion: productor.clasificacion,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            productorSuperiorId: productor.productorSuperiorId,
            companias: productor.companias.map(compania => ({
                aseguradoraId: compania.aseguradoraId,
                codigos: compania.codigos,
                estado: compania.estado
            }))
        })),
        { depth: null }
    );

    for (const codigo of codigosAuditados.values()) {

        console.log(
            `\nTITULARIDAD: ${codigo.aseguradoraId}` +
            ` - ${codigo.codigo}`
        );

        if (codigo.observacion) {

            console.log(
                "Observación:",
                codigo.observacion
            );
        }

        console.table(
            buscarTitularidad(codigo, productores)
        );
    }
}

// ============================================================
// AUDITORÍAS GENERALES DE LA ORGANIZACIÓN
// ============================================================

/**
 * Detecta códigos compartidos entre distintas personas
 * dentro de la planilla original.
 *
 * Estas coincidencias pueden representar subcódigos,
 * errores de carga o relaciones comerciales legítimas.
 */
function auditarCodigosCompartidosExcel(): void {

    const registros = new Map<string, string[]>();

    for (const productor of PRODUCTORES) {

        for (const codigo of productor.codigos) {

            const clave =
                `${codigo.aseguradoraId}:${codigo.codigo}`;

            const nombres = registros.get(clave) ?? [];

            if (!nombres.includes(productor.nombre)) {

                nombres.push(productor.nombre);
            }

            registros.set(clave, nombres);
        }
    }

    const compartidos = [...registros.entries()]
        .filter(([, nombres]) => nombres.length > 1)
        .map(([codigo, nombres]) => ({
            codigo,
            cantidad: nombres.length,
            productores: nombres.join(" | ")
        }));

    console.log("\n========================================");
    console.log("CÓDIGOS COMPARTIDOS EN EL EXCEL");
    console.log("========================================");

    console.table(compartidos);
}

/**
 * Identifica productores que ya poseen una relación
 * comercial o jerárquica con Lucas Rodríguez.
 *
 * Incluye referencias textuales y relaciones explícitas
 * mediante el identificador del productor superior.
 */
function auditarRelacionesExistentes(
    productores: PAS[]
): void {

    const relacionados = productores.filter(productor => {

        const vinculo = normalizarNombre(
            productor.vinculo ?? ""
        );

        return (
            vinculo.includes("RODRIGUEZ") ||
            productor.productorSuperiorId === ORGANIZADOR_ID
        );
    });

    console.log("\n========================================");
    console.log("RELACIONES EXISTENTES CON RODRÍGUEZ");
    console.log("========================================");

    console.table(
        relacionados.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            superiorId: productor.productorSuperiorId
        }))
    );
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la auditoría integral de la organización
 * de Lucas Rodríguez en modo exclusivamente de lectura.
 *
 * No incorpora productores, modifica documentos ni
 * asigna códigos comerciales.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA ORGANIZACIÓN LUCAS RODRÍGUEZ");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const productores = await repository.obtenerTodos();

    const catalogos = cargarCatalogos();

    console.log("Total PAS:", productores.length);

    console.log(
        "Personas relevadas:",
        PRODUCTORES.length
    );

    for (const catalogo of catalogos) {

        console.log(
            `Catálogo ${catalogo.aseguradoraId}:`,
            catalogo.productores.length
        );
    }

    for (const referencia of PRODUCTORES) {

        auditarProductor(
            referencia,
            productores,
            catalogos
        );
    }

    auditarCodigosCompartidosExcel();

    auditarRelacionesExistentes(productores);

    console.log("\n========================================");
    console.log("AUDITORÍA FINALIZADA");
    console.log("========================================");
    console.log("No se realizaron escrituras en Firestore.");
}

main().catch(error => {

    console.error(
        "Error durante la auditoría de Lucas Rodríguez:",
        error
    );

    process.exitCode = 1;
});
