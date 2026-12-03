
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
 * Representa un productor informado por el catálogo
 * local de una compañía aseguradora.
 */
interface ProductorCatalogo {

    codigo: string | number;
    nombre: string;
    matricula?: string | number | null;
    estado_id?: string | number | null;
}

/**
 * Agrupa los registros comerciales de una aseguradora.
 */
interface CatalogoAuditoria {

    aseguradoraId: string;
    productores: ProductorCatalogo[];
}

/**
 * Representa una posible coincidencia entre un productor
 * de Firestore y un registro del catálogo comercial.
 *
 * Una coincidencia no implica una confirmación de identidad.
 */
interface CoincidenciaCatalogo {

    aseguradoraId: string;
    nombre: string;
    codigo: string;
    matricula: string | null;
    estadoId: string | number | null;
    coincideNombre: boolean;
    coincideCodigo: boolean;
}

// ============================================================
// NORMALIZACIÓN
// ============================================================

/**
 * Normaliza un identificador comercial o matrícula.
 *
 * @returns Identificador textual o null si no está informado.
 */
function normalizarIdentificador(
    valor: string | number | null | undefined
): string | null {

    if (valor === null || valor === undefined) {

        return null;
    }

    return String(valor).trim() || null;
}

/**
 * Normaliza los componentes de un nombre para facilitar
 * comparaciones entre distintas fuentes de información.
 */
function normalizarNombre(nombre: string): string[] {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .split(/\s+/)
        .filter(Boolean)
        .sort();
}

/**
 * Detecta posibles coincidencias de nombres sin depender
 * del orden de sus componentes.
 *
 * Se exige un mínimo de dos componentes para reducir
 * coincidencias basadas únicamente en un apellido.
 */
function coincideNombre(
    referencia: string,
    candidato: string
): boolean {

    const partesReferencia = normalizarNombre(referencia);

    const partesCandidato = normalizarNombre(candidato);

    if (
        partesReferencia.length < 2 ||
        partesCandidato.length < 2
    ) {

        return false;
    }

    return (
        partesReferencia.every(
            parte => partesCandidato.includes(parte)
        ) ||
        partesCandidato.every(
            parte => partesReferencia.includes(parte)
        )
    );
}

// ============================================================
// CATÁLOGOS COMERCIALES
// ============================================================

/**
 * Carga un catálogo local de productores y comprueba
 * que su estructura principal sea un arreglo.
 *
 * @throws Error si el archivo no existe o es inválido.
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
 * Recupera los catálogos disponibles para contrastar
 * la identidad comercial de los productores.
 */
function cargarCatalogos(): CatalogoAuditoria[] {

    return [
        cargarCatalogo(
            "mercantil-andina",
            "src/companias/mercantil/models/data/productoresMA.json"
        ),
        cargarCatalogo(
            "rio-uruguay",
            "src/companias/rus/data/productoresRus-matricula.json"
        )
    ];
}

// ============================================================
// ANÁLISIS DE PRODUCTORES
// ============================================================

/**
 * Determina si un productor carece de matrícula informada.
 *
 * No interpreta la ausencia de matrícula como evidencia
 * de que la persona no sea un PAS.
 */
function noTieneMatricula(productor: PAS): boolean {

    return normalizarIdentificador(
        productor.matricula
    ) === null;
}

/**
 * Recupera los códigos registrados como propios
 * dentro de las compañías del productor.
 */
function obtenerCodigosPropios(productor: PAS) {

    return productor.companias
        .filter(
            compania => compania.estado === "PROPIO"
        )
        .flatMap(
            compania => compania.codigos.map(
                codigo => ({
                    aseguradoraId: compania.aseguradoraId,
                    codigo
                })
            )
        );
}

/**
 * Busca posibles coincidencias en los catálogos locales
 * mediante nombre y códigos comerciales.
 *
 * Se consideran todos los estados de los códigos para
 * detectar también referencias pendientes de revisión.
 */
function buscarCoincidenciasCatalogos(
    productor: PAS,
    catalogos: CatalogoAuditoria[]
): CoincidenciaCatalogo[] {

    const coincidencias: CoincidenciaCatalogo[] = [];

    for (const catalogo of catalogos) {

        const codigosRegistrados = new Set(
            productor.companias
                .filter(
                    compania =>
                        compania.aseguradoraId ===
                        catalogo.aseguradoraId
                )
                .flatMap(
                    compania => compania.codigos.map(
                        codigo => codigo.trim()
                    )
                )
        );

        for (const registro of catalogo.productores) {

            const codigo = normalizarIdentificador(
                registro.codigo
            );

            if (!codigo) {

                continue;
            }

            const nombreCoincidente = coincideNombre(
                productor.nombre,
                registro.nombre
            );

            const codigoCoincidente =
                codigosRegistrados.has(codigo);

            if (
                !nombreCoincidente &&
                !codigoCoincidente
            ) {

                continue;
            }

            coincidencias.push({
                aseguradoraId: catalogo.aseguradoraId,
                nombre: registro.nombre,
                codigo,
                matricula: normalizarIdentificador(
                    registro.matricula
                ),
                estadoId: registro.estado_id ?? null,
                coincideNombre: nombreCoincidente,
                coincideCodigo: codigoCoincidente
            });
        }
    }

    return coincidencias;
}

/**
 * Busca otros productores que podrían representar
 * a la misma persona dentro de Firestore.
 *
 * Permite detectar posibles registros duplicados
 * antes de completar una matrícula faltante.
 */
function buscarCoincidenciasFirestore(
    productor: PAS,
    productores: PAS[],
    coincidenciasCatalogos: CoincidenciaCatalogo[]
) {

    const matriculasCandidatas = new Set(
        coincidenciasCatalogos
            .filter(
                coincidencia =>
                    coincidencia.coincideNombre &&
                    coincidencia.matricula !== null
            )
            .map(coincidencia => coincidencia.matricula)
    );

    return productores
        .filter(candidato => {

            if (candidato.id === productor.id) {

                return false;
            }

            const matricula = normalizarIdentificador(
                candidato.matricula
            );

            return (
                coincideNombre(
                    productor.nombre,
                    candidato.nombre
                ) ||
                (
                    matricula !== null &&
                    matriculasCandidatas.has(matricula)
                )
            );
        })
        .map(candidato => ({
            id: candidato.id,
            nombre: candidato.nombre,
            matricula: candidato.matricula,
            estado: candidato.estado,
            ejecutivaId: candidato.ejecutivaId
        }));
}

// ============================================================
// AUDITORÍA INDIVIDUAL
// ============================================================

/**
 * Presenta la situación comercial de un productor
 * cuya matrícula no se encuentra informada.
 *
 * No modifica ni completa automáticamente sus datos.
 */
function auditarProductor(
    productor: PAS,
    productores: PAS[],
    catalogos: CatalogoAuditoria[]
): void {

    console.log("\n========================================");
    console.log("PRODUCTOR:", productor.nombre);
    console.log("ID:", productor.id);
    console.log("========================================");

    console.dir({
        matricula: productor.matricula,
        estado: productor.estado,
        clasificacion: productor.clasificacion,
        vinculo: productor.vinculo,
        ejecutivaId: productor.ejecutivaId,
        tipoGestion: productor.tipoGestion,
        productorSuperiorId: productor.productorSuperiorId,
        origen: productor.origen,
        filaOrigen: productor.filaOrigen,
        otrasCompanias: productor.otrasCompanias
    }, { depth: null });

    console.log("\nCOMPAÑÍAS:");

    console.table(
        productor.companias.map(compania => ({
            aseguradoraId: compania.aseguradoraId,
            codigos: compania.codigos.join(", "),
            estado: compania.estado
        }))
    );

    console.log(
        "\nCantidad de códigos propios:",
        obtenerCodigosPropios(productor).length
    );

    console.log(
        "\nPARTICULARIDADES:",
        productor.particularidades ?? "Sin particularidades"
    );

    const coincidenciasCatalogos =
        buscarCoincidenciasCatalogos(
            productor,
            catalogos
        );

    console.log("\nCOINCIDENCIAS EN CATÁLOGOS:");

    console.table(coincidenciasCatalogos);

    const coincidenciasFirestore =
        buscarCoincidenciasFirestore(
            productor,
            productores,
            coincidenciasCatalogos
        );

    console.log("\nOTRAS COINCIDENCIAS EN FIRESTORE:");

    console.table(coincidenciasFirestore);
}

// ============================================================
// RESUMEN GENERAL
// ============================================================

/**
 * Calcula indicadores que permiten dimensionar el problema
 * de las matrículas faltantes dentro de la colección.
 *
 * Las categorías son descriptivas y no determinan
 * automáticamente la condición profesional del productor.
 */
function mostrarResumen(
    productores: PAS[],
    sinMatricula: PAS[],
    catalogos: CatalogoAuditoria[]
): void {

    const conCodigosPropios = sinMatricula.filter(
        productor =>
            obtenerCodigosPropios(productor).length > 0
    );

    const sinCodigosPropios = sinMatricula.filter(
        productor =>
            obtenerCodigosPropios(productor).length === 0
    );

    const sinNingunCodigo = sinMatricula.filter(
        productor =>
            productor.companias.every(
                compania => compania.codigos.length === 0
            )
    );

    const conMatriculaCandidata = sinMatricula.filter(
        productor =>
            buscarCoincidenciasCatalogos(
                productor,
                catalogos
            ).some(
                coincidencia =>
                    coincidencia.matricula !== null
            )
    );

    console.log("\n========================================");
    console.log("RESUMEN GENERAL");
    console.log("========================================");

    console.table({
        totalProductores: productores.length,

        conMatricula:
            productores.length - sinMatricula.length,

        sinMatricula: sinMatricula.length,

        activosSinMatricula: sinMatricula.filter(
            productor => productor.estado === "ACTIVO"
        ).length,

        bajasSinMatricula: sinMatricula.filter(
            productor => productor.estado === "BAJA"
        ).length,

        pendientesSinMatricula: sinMatricula.filter(
            productor => productor.estado === "PENDIENTE"
        ).length,

        sinMatriculaConCodigosPropios:
            conCodigosPropios.length,

        sinMatriculaSinCodigosPropios:
            sinCodigosPropios.length,

        sinMatriculaSinNingunCodigo:
            sinNingunCodigo.length,

        conPosibleMatriculaEnCatalogos:
            conMatriculaCandidata.length
    });

    console.log("\nPRODUCTORES SIN MATRÍCULA:");

    console.table(
        sinMatricula.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            estado: productor.estado,
            vinculo: productor.vinculo,
            ejecutiva: productor.ejecutivaId,
            codigosPropios:
                obtenerCodigosPropios(productor).length
        }))
    );
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la auditoría general de productores sin matrícula.
 *
 * Todas las operaciones sobre Firestore son de lectura.
 * No realiza altas, actualizaciones ni eliminaciones.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA DE PRODUCTORES SIN MATRÍCULA");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const productores = await repository.obtenerTodos();

    const catalogos = cargarCatalogos();

    const sinMatricula = productores
        .filter(noTieneMatricula)
        .sort(
            (a, b) => a.nombre.localeCompare(b.nombre)
        );

    console.log("Total productores:", productores.length);

    console.log("Sin matrícula:", sinMatricula.length);

    for (const catalogo of catalogos) {

        console.log(
            `Catálogo ${catalogo.aseguradoraId}:`,
            catalogo.productores.length
        );
    }

    for (const productor of sinMatricula) {

        auditarProductor(
            productor,
            productores,
            catalogos
        );
    }

    mostrarResumen(
        productores,
        sinMatricula,
        catalogos
    );

    console.log("\n========================================");
    console.log("AUDITORÍA FINALIZADA");
    console.log("========================================");

    console.log(
        "No se realizaron escrituras en Firestore."
    );
}

main().catch(error => {

    console.error(
        "Error durante la auditoría:",
        error
    );

    process.exitCode = 1;
});
